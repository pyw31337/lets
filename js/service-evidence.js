const serviceNames = {
  news: '뉴스보드', culture: '컬처플로우', pick: '렛츠픽', hair: '렛츠헤어', meat: '렛츠미트',
  cart: '렛츠카트', camp: '렛츠캠프', cctv: 'CCTV', metro: '메트로 라이브',
  calendar: '모여라 달력', law: '렛츠로', insu: '렛츠인슈', people: '렛츠피플',
  asset: '렛츠자산', art: '렛츠아트', buy: '렛츠바이', limery: '라임리',
};

const number = new Intl.NumberFormat('ko-KR');
const dateTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function sourceLink(url, label) {
  const safe = new URL(url);
  if (safe.protocol !== 'https:' || safe.username || safe.password) throw new Error('invalid evidence URL');
  const link = node('a', label, 'action');
  link.href = safe.href;
  return link;
}

function appendMetrics(card, metrics) {
  const values = node('dl', '', 'evidence-metrics');
  for (const [name, value] of Object.entries(metrics || {})) {
    if (value == null) continue;
    values.append(node('dt', name), node('dd', typeof value === 'number' ? number.format(value) : String(value)));
  }
  card.append(values);
}

async function loadServiceEvidence() {
  const status = document.querySelector('#evidence-updated');
  try {
    const [response, hubResponse, freeTierResponse] = await Promise.all([
      fetch('data/service_evidence.json', { cache: 'no-cache' }),
      fetch('data/cross_validation_hub.json', { cache: 'no-cache' }).catch(() => null),
      fetch('data/free_tier_safety.json', { cache: 'no-cache' }).catch(() => null),
    ]);
    if (!response.ok) throw new Error('evidence unavailable');
    const data = await response.json();
    const hub = hubResponse && hubResponse.ok ? await hubResponse.json() : null;
    const freeTier = freeTierResponse && freeTierResponse.ok ? await freeTierResponse.json() : null;
    const checks = document.querySelector('#evidence-checks');
    const sources = document.querySelector('#evidence-sources');
    if (freeTier?.summary) {
      const card = node('article', '', 'linkage-card');
      card.append(
        node('h4', '무료 티어 적산속도 & 안전기간 모니터', 'linkage-title'),
        node('p', freeTier.cloudflare_r2?.note || 'GitHub 저장소 용량(5 GB), R2(10 GB), Actions 무료 한도(비공개 2,000분/월) 실측 점검입니다.', 'muted')
      );
      appendMetrics(card, {
        '2GB 초과 저장소': (freeTier.summary.repos_over_2gb || []).join(', ') || '없음',
        'Limery 월 예상 Actions(분)': freeTier.summary.limery_actions_projected_30d_min,
        'Limery 안전 가동일(월)': freeTier.summary.limery_actions_safe_days_per_month,
        'R2 실사용(GB)': freeTier.summary.r2_used_gb,
        'R2 백필 후 예상(GB)': freeTier.summary.r2_projected_total_gb,
      });
      checks.append(card);
    }
    for (const pillar of (hub?.pillars || [])) {
      const card = node('article', '', 'linkage-card');
      card.append(node('h4', pillar.title, 'linkage-title'), node('p', pillar.correction || '', 'muted'));
      appendMetrics(card, pillar.metrics);
      checks.append(card);
    }
    for (const check of data.checks) {
      const card = node('article', '', 'linkage-card');
      card.append(node('h4', check.title, 'linkage-title'), node('p', check.detail, 'muted'));
      appendMetrics(card, check.metrics);
      for (const [label, items = []] of [
        ['시작일 확인이 필요한 행사', check.dateReviews],
        ['제목 확인이 필요한 행사', check.titleReviews],
        ['장소 확인이 필요한 행사', check.venueReviews],
      ]) {
        if (!items.length) continue;
        const details = node('details');
        details.append(node('summary', label + ' (' + number.format(items.length) + '건)'));
        const list = node('ul', '', 'evidence-review-list');
        for (const item of items) {
          const reason = item.reason ? ` · ${item.reason}` : '';
          list.append(node('li', `${item.title}${reason} · 컬처플로우 ${item.upstream || '기록 없음'} · 모여라 달력 ${item.calendar || '기록 없음'}`));
        }
        details.append(list);
        card.append(details);
      }
      if (check.differentYears?.length) card.append(node('p', '값 차이 연도 ' + check.differentYears.join(', '), 'muted'));
      if (check.source) card.append(sourceLink(check.source, '대조 원천 보기'));
      checks.append(card);
    }
    if (!data.checks.length) checks.append(node('p', '현재 대조 가능한 근거를 확인 중입니다.', 'muted'));
    for (const [id, source] of Object.entries(data.services)) {
      const card = node('article', '', 'linkage-card');
      card.append(node('h4', serviceNames[id] || id, 'linkage-title'), node('p', source.label, 'muted'));
      appendMetrics(card, source.metrics);
      if (source.error) card.append(node('p', source.error, 'status-stale'));
      if (source.note) card.append(node('p', source.note, 'muted'));
      if (source.ledger?.observed_at) {
        const seenAt = new Date(source.ledger.observed_at);
        if (!Number.isNaN(seenAt.getTime())) {
          card.append(node('p', '운영 원장 ' + dateTime.format(seenAt), 'muted'));
        }
      }
      card.append(sourceLink(source.url, '자료 보기'));
      sources.append(card);
    }
    status.textContent = '자료 확인 ' + dateTime.format(new Date(data.generatedAt));
  } catch {
    status.textContent = '교차검증 자료를 불러오지 못했습니다.';
  }
}

loadServiceEvidence();
