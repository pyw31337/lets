/* 한도·이용 조건·동의 문구. 동의 문구를 고치면 VERSION 도 반드시 바꾼다(다음 업로드부터 새로 받는다). */
export const LIMITS = {
  audioBytes: 20 * 1024 * 1024,
  coverBytes: 1024 * 1024,
  minSeconds: 45,
  maxSeconds: 15 * 60,
  pendingPerUser: 3,
  tracksPerUser: 30,
  newTracksPerDay: 3,
  audioPerDay: 10,
  coverPerDay: 20,
  bucketBytes: 10e9,
};
export const LICENSES = {
  'LETS-ONLY': { ko: '렛츠뮤직에서만 듣기', url: '' },
  'CC BY-NC': { ko: '크리에이티브 커먼즈 저작자표시-비영리', url: 'https://creativecommons.org/licenses/by-nc/4.0/deed.ko', nc: true },
  'CC BY-NC-ND': { ko: '크리에이티브 커먼즈 저작자표시-비영리-변경금지', url: 'https://creativecommons.org/licenses/by-nc-nd/4.0/deed.ko', nc: true, nd: true },
  'CC BY': { ko: '크리에이티브 커먼즈 저작자표시', url: 'https://creativecommons.org/licenses/by/4.0/deed.ko' },
};
export const CONSENT = {
  version: '2026-12-23-draft', // 전문가 확인 전 초안
  items: [
    { id: 'rights', text: '제가 만들었거나, 함께 만든 사람 모두에게 허락받은 곡입니다(작곡·작사·연주·녹음).' },
    { id: 'no_trust', text: '음악저작권협회 등 신탁단체에 맡긴 곡이 아닙니다.' },
    { id: 'no_copy', text: '커버곡이 아니고, 허락받지 않은 샘플이 없으며, 실제 가수의 목소리를 흉내 내지 않았습니다.' },
    { id: 'ai_terms', text: 'AI 서비스에서 정식으로 내려받은 파일이고, 제가 쓴 요금제에서 비상업 공개가 허용됩니다.', ai: true },
    { id: 'age', text: '만 14세 이상이며, 언제든 곡을 내릴 수 있다는 안내를 받았습니다.' },
  ],
};
