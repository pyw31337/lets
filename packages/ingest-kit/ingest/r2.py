"""R2(S3 호환) 저장소. 텍스트만 올린다 — 원본 PDF 는 올리지 않고 외장하드(볼트)에 둔다.
환경변수: R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, CF_ACCOUNT_ID. 버킷: letsinsu-text, letslaw-text."""
import gzip, hashlib, json, os, tempfile
from pathlib import Path

class R2:
    def __init__(self, bucket):
        import boto3
        from botocore.config import Config
        self.bucket = bucket
        self.s3 = boto3.client("s3", endpoint_url=f"https://{os.environ['CF_ACCOUNT_ID']}.r2.cloudflarestorage.com",
                               aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"], aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"], region_name="auto",
                               config=Config(connect_timeout=10, read_timeout=45, retries={"total_max_attempts": 1}))

    def put_json_gz(self, key, obj):
        data = gzip.compress(json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode(), 6)
        self.s3.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType="application/json", ContentEncoding="gzip")
        return len(data)

    def exists(self, key):
        try: self.s3.head_object(Bucket=self.bucket, Key=key); return True
        except Exception: return False

class LocalStore:
    """시험·R2 키가 없을 때의 임시 저장소(볼트 폴더)."""
    def __init__(self, root):
        self.root = root

    def put_json_gz(self, key, obj):
        data = gzip.compress(json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0)
        atomic_bytes(Path(self.root) / key, data)
        return len(data)

    def exists(self, key):
        return os.path.exists(os.path.join(self.root, key))


def atomic_bytes(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(dir=path.parent, prefix=".in-progress-")
    try:
        with os.fdopen(fd, "wb") as out:
            out.write(data)
            out.flush()
            os.fsync(out.fileno())
        os.replace(temp, path)
    finally:
        Path(temp).unlink(missing_ok=True)


def archive_raw(vault, data, suffix, compress=False):
    checksum = hashlib.sha256(data).hexdigest()
    path = Path(vault) / "raw" / checksum[:2] / (checksum + suffix)
    if not path.is_file():
        atomic_bytes(path, gzip.compress(data, mtime=0) if compress else data)
    return path
