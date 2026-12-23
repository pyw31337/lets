/* MP3(MPEG Layer III) 머리말 해석. 파일 전체를 읽지 않고 앞부분만으로 형식과 길이를 구한다. */
const V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/** ID3v2 태그가 끝나는 위치. 태그가 없으면 0 */
export function id3End(b) {
  if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return 0;
  const size = ((b[6] & 127) << 21) | ((b[7] & 127) << 14) | ((b[8] & 127) << 7) | (b[9] & 127);
  return 10 + size + (b[5] & 0x10 ? 10 : 0);
}

function frameAt(b, i) {
  if (i + 4 > b.length || b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const ver = (b[i + 1] >> 3) & 3;
  const layer = (b[i + 1] >> 1) & 3;
  const br = b[i + 2] >> 4;
  const sr = (b[i + 2] >> 2) & 3;
  if (ver === 1 || layer !== 1 || br === 0 || br === 15 || sr === 3) return null;
  const kbps = (ver === 3 ? V1 : V2)[br];
  const rate = RATES[ver][sr];
  const samples = ver === 3 ? 1152 : 576;
  const size = Math.floor((samples / 8) * kbps * 1000 / rate) + ((b[i + 2] >> 1) & 1);
  return { ver, kbps, rate, samples, size, mono: (b[i + 3] >> 6) === 3 };
}
const tag = (b, i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;

/** b: 태그 뒤 첫 바이트들, audioBytes: 태그를 뺀 크기. MP3가 아니면 null, 맞으면 { duration, kbps } */
export function parseMp3(b, audioBytes) {
  for (let i = 0; i + 4 < b.length; i++) {
    const f = frameAt(b, i);
    if (!f) continue;
    /* 우연히 맞은 두 바이트를 거르려고 이어지는 두 프레임까지 같은 형식인지 본다 */
    const f2 = frameAt(b, i + f.size);
    const f3 = f2 && frameAt(b, i + f.size + f2.size);
    if (!f2 || !f3 || f2.rate !== f.rate || f3.rate !== f.rate || f2.ver !== f.ver || f3.ver !== f.ver) continue;
    let frames = 0;
    const x = i + 4 + (f.ver === 3 ? (f.mono ? 17 : 32) : (f.mono ? 9 : 17));
    if ((tag(b, x) === 'Xing' || tag(b, x) === 'Info') && (b[x + 7] & 1)) frames = u32(b, x + 8);
    else if (tag(b, i + 36) === 'VBRI') frames = u32(b, i + 50);
    const duration = frames ? (frames * f.samples) / f.rate : ((audioBytes - i) * 8) / (f.kbps * 1000);
    return { duration: Math.round(duration * 10) / 10, kbps: f.kbps };
  }
  return null;
}
