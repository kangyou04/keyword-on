const footer = document.querySelector('footer');
const panel = document.createElement('section');
panel.className = 'site-sharing';
panel.setAttribute('aria-label', '키워드 온 공유');
panel.innerHTML = '<strong>좋은 키워드, 함께 찾아요</strong><div class="share-actions"><button type="button" data-share="copy">🔗 링크 복사</button><button type="button" data-share="x">𝕏 X</button><button type="button" data-share="line">LINE</button><button type="button" data-share="kakao">카카오톡</button><button type="button" data-share="instagram">◎ 인스타그램</button><button type="button" data-share="more">↗ 더 공유하기</button></div><p class="share-feedback" role="status" aria-live="polite"></p><a class="business-email" href="mailto:kangyou04@naver.com">비즈니스 문의 · kangyou04@naver.com</a>';
footer.prepend(panel);
const feedback = panel.querySelector('.share-feedback');
const shareUrl = () => new URL('/#home', location.origin).href;
async function copyLink(message = '링크를 복사했어요.') {
  try { await navigator.clipboard.writeText(shareUrl()); feedback.textContent = message; }
  catch { feedback.textContent = '아래 링크를 선택해 복사해 주세요.'; let input = panel.querySelector('.share-link'); if (!input) { input = document.createElement('input'); input.className = 'share-link'; input.readOnly = true; input.setAttribute('aria-label','공유할 사이트 주소'); panel.append(input); } input.value = shareUrl(); input.focus(); input.select(); }
}
panel.addEventListener('click', async event => {
  const target = event.target.closest('[data-share]'); if (!target) return;
  const kind = target.dataset.share;
  if (['localhost','127.0.0.1','[::1]'].includes(location.hostname)) return copyLink('현재는 내 컴퓨터 전용 주소예요. 다른 사람은 접속할 수 없으며, 공개 배포 후 공유할 수 있어요.');
  if (kind === 'copy') return copyLink();
  if (kind === 'x' || kind === 'line') {
    const url = new URL(kind === 'x' ? 'https://twitter.com/intent/tweet' : 'https://social-plugins.line.me/lineit/share');
    url.searchParams.set('url', shareUrl()); url.searchParams.set('text','키워드 온 — 검색 수요와 콘텐츠 주제를 함께 찾아보세요.');
    window.open(url.href, '_blank', 'noopener,noreferrer'); feedback.textContent = '공유 창에서 내용을 확인한 뒤 직접 전송해 주세요.'; return;
  }
  if (navigator.share) {
    try { await navigator.share({ title:'키워드 온', text:'검색 수요와 콘텐츠 주제를 함께 찾아보세요.', url:shareUrl() }); feedback.textContent = '공유 메뉴를 사용했어요.'; }
    catch (error) { if (error.name !== 'AbortError') await copyLink('공유 메뉴를 열지 못해 링크를 복사했어요.'); }
  } else await copyLink(kind === 'instagram' ? '링크를 복사했어요. 인스타그램 DM에 붙여넣거나 스토리의 링크 스티커에 넣어 주세요.' : kind === 'kakao' ? '링크를 복사했어요. 카카오톡 대화창에 붙여넣어 주세요.' : '링크를 복사했어요. 원하는 앱에 붙여넣어 주세요.');
});
