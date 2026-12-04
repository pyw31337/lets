"""R2(S3 호환) 저장소. 텍스트만 올린다 — 원본 PDF 는 올리지 않고 외장하드(볼트)에 둔다.
환경변수: R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, CF_ACCOUNT_ID. 버킷: letsinsu-text, letslaw-text."""
import gzip, json, os

class R2:
    def __init__(self, bucket):
        import boto3
        self.bucket = bucket
        self.s3 = boto3.client("s3", endpoint_url=f"https://{os.environ['CF_ACCOUNT_ID']}.r2.cloudflarestorage.com",
                               aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"], aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"], region_name="auto")

    def put_json_gz(self, key, obj):
        data = gzip.compress(json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode(), 6)
        self.s3.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType="application/json", ContentEncoding="gzip")
        return len(data)

    def exists(self, key):
        try: self.s3.head_object(Bucket=self.bucket, Key=key); return True
        except Exception: return False

class LocalStore:
    """시험·R2 키가 없을 때의 임시 저장소(볼트 폴더)."""
    def __init__(self, root): self.root = root
    def put_json_gz(self, key, obj):
        p = os.path.join(self.root, key); os.makedirs(os.path.dirname(p), exist_ok=True)
        data = gzip.compress(json.dumps(obj, ensure_ascii=False).encode()); open(p, "wb").write(data); return len(data)
    def exists(self, key): return os.path.exists(os.path.join(self.root, key))
