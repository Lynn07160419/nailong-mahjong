import { BASE_PATH } from './shared.js';
import { openDialog, closeDialog, dialogSession, animate, timing } from './motion.js';

const $ = selector => document.querySelector(selector);
const treeURL = id => { const url = new URL(BASE_PATH, location.origin); url.searchParams.set('tree', id); return url.href; };
const copy = async (value, field) => {
  if (navigator.clipboard) { try { await navigator.clipboard.writeText(value); return; } catch {} }
  const temporary = document.createElement('textarea'); temporary.value = value; temporary.setAttribute('aria-label', '复制内容');
  temporary.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0;width:1px;height:1px;';
  (field.closest('dialog') || document.body).append(temporary); temporary.focus(); temporary.select();
  const copied = document.execCommand('copy'); temporary.remove();
  if (!copied) { field.focus(); field.select(); throw new Error('请长按选中的内容，选择复制。'); }
};

export function createPersonalExperience({ treeId, landing, getState, onIdentity, onAuthStart, onAuthenticated, onSettled, navigate, canChangeAccount, settings, toast }) {
  let session = { user: null, treeId: null, viewerKey: 'loading' };
  let mode = 'register', authBusy = false, pendingRecovery = null;
  let shareURL = '', shareSequence = 0, nameBusy = false;
  let identityEpoch = 0, logoutBusy = false;
  const request = async (path, data) => {
    const response = await fetch(BASE_PATH + 'api/' + path, {
      cache: 'no-store', ...(data ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {}),
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '没有完成，请再试一次');
    return result;
  };
  function updateSession(next, controlled = false) {
    const previous = session;
    session = { user: next.user ?? null, treeId: next.treeId ?? next.myTreeId ?? null, viewerKey: next.viewerKey || next.user?.id || 'guest' };
    if (!controlled && previous.viewerKey !== 'loading' && previous.viewerKey !== session.viewerKey) identityEpoch++;
    if (previous.user?.id !== session.user?.id) {
      $('#recovery-code').value = '';
      if ($('#recovery-dialog').open) void closeDialog($('#recovery-dialog'));
      try {
        if (previous.user) sessionStorage.removeItem('naiwa-recovery:' + previous.user.id);
        const saved = session.user && JSON.parse(sessionStorage.getItem('naiwa-recovery:' + session.user.id));
        pendingRecovery = saved?.until > Date.now() ? saved : null;
        if (session.user && !pendingRecovery) sessionStorage.removeItem('naiwa-recovery:' + session.user.id);
      } catch { pendingRecovery = null; }
    }
    if (previous.viewerKey !== session.viewerKey) onIdentity(session, previous, { controlled });
    render();
  }
  function render() {
    const tree = getState().tree, own = Boolean(tree?.isOwner), button = $('#account-button');
    button.disabled = session.viewerKey === 'loading';
    button.textContent = own ? '我的小屋' : landing && !session.user ? '登录' : session.user ? '我的树' : '我也种一棵';
    button.setAttribute('aria-label', own ? '账号与设置' : button.textContent);
    $('#share-button').hidden = landing;
    $('#share-button').lastElementChild.textContent = own ? '邀请朋友' : '分享';
    $('#share-button').setAttribute('aria-label', own ? '邀请朋友来留言' : '分享这棵树');
    document.body.dataset.personalTree = String(Boolean(tree && tree.id !== 'shared'));
    $('#theme-heading').hidden = !own && !landing;
    $('#tree-themes').hidden = !own && !landing;
    const title = $('#tree-title'), name = landing ? (session.user ? '你的圣诞树，已经种好' : '你的圣诞树，等你来种') : tree?.name || '圣诞树';
    const signature = name + ':' + own;
    if (title.dataset.signature !== signature) {
      title.dataset.signature = signature;
      if (own) {
        const edit = document.createElement('button'); edit.className = 'title-edit'; edit.textContent = name;
        edit.setAttribute('aria-label', '修改树名，当前：' + name); edit.addEventListener('click', () => openAccount(true)); title.replaceChildren(edit);
      } else if (landing) title.innerHTML = `你的<span class="desktop-break"><br></span>圣诞树<span class="mobile-title-tail">，${session.user ? '已经种好' : '等你来种'}</span>`;
      else title.textContent = name;
      document.body.classList.toggle('long-tree-title', [...name].length > 14);
      document.title = name + ' · 奶蛙圣诞小屋';
    }
    $('.intro-copy').textContent = landing ? (session.user ? '回到自己的树，给它起个喜欢的名字。' : '一人一棵，等微信好友来挂上祝福。') : own ? '把这棵树分享给朋友，收下冬天的心意。' : '留一句祝福，挂在 TA 的星光里。';
    $('.handwritten').textContent = own ? 'A little tree, all your own.' : 'Where little wishes glow.';
    $('#account-name').textContent = session.user ? '当前账号：' + session.user.username : '';
    $('#recovery-pending').hidden = !pendingRecovery;
  }
  function openAccount(focusName = false) {
    if (!session.user) return openAuth('login');
    if (!getState().tree?.isOwner) return navigate(treeURL(session.treeId));
    $('#tree-name').value = getState().tree.name; $('#settings-error').textContent = '';
    openDialog($('#account-dialog'));
    if (focusName) { $('#tree-name').focus(); $('#tree-name').select(); }
  }
  function authLabels() {
    const register = mode === 'register', recover = mode === 'recover';
    $('#auth-title').textContent = register ? '拥有自己的圣诞树' : recover ? '找回自己的树' : '回到自己的圣诞树';
    $('#auth-description').textContent = register ? '创建后就有专属链接，朋友打开就能留言。' : recover ? '用创建时保存的找回码，重新设置密码。' : '用原来的账号登录，树和祝福都还在。';
    $('#auth-submit').textContent = register ? '创建我的树' : recover ? '重设密码并登录' : '登录';
    $('#password-label').textContent = mode === 'login' ? '密码' : recover ? '设置新密码' : '设置密码';
    $('#auth-password').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    $('#auth-password').minLength = mode === 'login' ? 1 : 8;
    $('#username-hint').hidden = !register; $('#password-hint').hidden = mode === 'login';
    $('#recovery-field').hidden = !recover; $('#auth-recovery').required = recover;
    $('#auth-switch').textContent = register ? '已有账号？登录' : recover ? '想起密码了，返回登录' : '还没有树？创建一个';
    $('#auth-forgot').hidden = mode !== 'login'; $('#auth-error').textContent = '';
  }
  function openAuth(next = 'register') {
    if (session.viewerKey === 'loading') { toast('正在打开小屋，请稍候'); return; }
    if (authBusy) { toast('账号正在保存，马上就好'); return; }
    if (!canChangeAccount()) return;
    mode = next; authLabels(); openDialog($('#auth-dialog')); $('#auth-title').focus({ preventScroll: true });
  }
  async function ownTree() {
    if (session.treeId) return navigate(treeURL(session.treeId));
    openAuth('register');
  }
  $('#account-button').addEventListener('click', () => {
    if (getState().tree?.isOwner) openAccount();
    else if (session.treeId) navigate(treeURL(session.treeId));
    else openAuth(landing ? 'login' : 'register');
  });
  $('#auth-switch').addEventListener('click', () => { mode = mode === 'register' || mode === 'recover' ? 'login' : 'register'; authLabels(); void animate($('#auth-form'), [{ opacity: .55 }, { opacity: 1 }], timing.quick); });
  $('#auth-forgot').addEventListener('click', () => { mode = 'recover'; authLabels(); $('#auth-recovery').focus(); });
  $('#show-password').addEventListener('click', () => {
    const show = $('#auth-password').type === 'password'; $('#auth-password').type = show ? 'text' : 'password';
    $('#show-password').textContent = show ? '隐藏' : '显示'; $('#show-password').setAttribute('aria-pressed', String(show)); $('#show-password').setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
  });
  function showRecovery() {
    if (!pendingRecovery) return;
    if (pendingRecovery.userId !== session.user?.id || pendingRecovery.until <= Date.now()) {
      try { if (pendingRecovery.userId) sessionStorage.removeItem('naiwa-recovery:' + pendingRecovery.userId); } catch {}
      pendingRecovery = null; render(); toast('找回码已收起，请使用账号密码登录'); return;
    }
    $('#recovery-code').value = pendingRecovery.code; $('#recovery-error').textContent = ''; $('#save-recovery').textContent = '复制账号和找回码';
    $('#recovery-title').textContent = pendingRecovery.recovered ? '已经找回你的树' : '你的树有家了';
    openDialog($('#recovery-dialog')); $('#recovery-title').focus({ preventScroll: true });
  }
  $('#auth-form').addEventListener('submit', async event => {
    event.preventDefault(); if (authBusy || !canChangeAccount()) return;
    const currentMode = mode, windowSession = dialogSession($('#auth-dialog')), epoch = ++identityEpoch;
    let completed = false;
    const payload = { username: $('#auth-username').value.trim(), password: $('#auth-password').value };
    if (currentMode === 'recover') payload.recoveryCode = $('#auth-recovery').value.trim();
    authBusy = true; onAuthStart(); $('#auth-error').textContent = ''; $('#auth-submit').textContent = currentMode === 'register' ? '正在种下你的树…' : '正在回到小屋…';
    for (const el of $('#auth-form').querySelectorAll('input,button')) el.disabled = true;
    try {
      const result = await request('auth/' + currentMode, payload); if (epoch !== identityEpoch) return; updateSession(result, true);
      await onAuthenticated(result);
      if (epoch !== identityEpoch || result.user.id !== session.user?.id) return;
      const sameWindow = $('#auth-dialog').open && dialogSession($('#auth-dialog')) === windowSession;
      $('#auth-password').value = ''; $('#auth-recovery').value = '';
      if (result.recoveryCode) {
        pendingRecovery = { code: result.recoveryCode, username: result.user.username, userId: result.user.id, recovered: currentMode === 'recover', until: Date.now() + 15 * 60 * 1000 };
        try { sessionStorage.setItem('naiwa-recovery:' + result.user.id, JSON.stringify(pendingRecovery)); } catch {}
      }
      render();
      if (sameWindow) {
        await closeDialog($('#auth-dialog'));
        if (epoch !== identityEpoch || result.user.id !== session.user?.id) return;
        if (pendingRecovery && result.recoveryCode) showRecovery();
        else if (landing) navigate(treeURL(result.treeId));
        else toast('已登录，继续给朋友写祝福吧', '我的树', ownTree);
      } else toast('已登录，账号已经保存', result.recoveryCode ? '保存找回码' : '我的树', result.recoveryCode ? showRecovery : ownTree);
      completed = true;
    } catch (error) {
      if (epoch !== identityEpoch) return;
      const message = ['TypeError', 'TimeoutError', 'AbortError'].includes(error.name) ? '连接暂时中断，请再试一次。' : error.message;
      $('#auth-error').textContent = message;
      if (!$('#auth-dialog').open) toast(message, '继续', () => openAuth(currentMode));
      await onAuthenticated(session);
    } finally { authBusy = false; for (const el of $('#auth-form').querySelectorAll('input,button')) el.disabled = false; $('#auth-submit').textContent = mode === 'register' ? '创建我的树' : mode === 'recover' ? '重设密码并登录' : '登录'; onSettled(completed); }
  });
  $('#save-recovery').addEventListener('click', async () => {
    if (!pendingRecovery) return;
    const value = `奶蛙圣诞小屋\n账号：${pendingRecovery.username}\n找回码：${pendingRecovery.code}\n登录地址：${new URL(BASE_PATH, location.origin).href}\n请仅自己保存，不要作为邀请链接分享。`;
    try { await copy(value, $('#recovery-code')); $('#save-recovery').textContent = '已复制，保存到自己的备忘录'; $('#recovery-error').textContent = ''; try { sessionStorage.removeItem('naiwa-recovery:' + pendingRecovery.userId); } catch {} }
    catch (error) { $('#recovery-error').textContent = error.message; }
  });
  $('#recovery-continue').addEventListener('click', async () => { await closeDialog($('#recovery-dialog')); navigate(treeURL(session.treeId)); });
  $('#recovery-dialog').addEventListener('close', () => { $('#recovery-code').value = ''; });
  $('#recovery-pending').addEventListener('click', showRecovery);
  $('#tree-settings-form').addEventListener('submit', async event => {
    event.preventDefault(); if (nameBusy) return;
    const name = $('#tree-name').value.trim(); if (!name) { $('#settings-error').textContent = '给这棵树起个名字吧。'; return; }
    const windowSession = dialogSession($('#account-dialog')); nameBusy = true; $('#save-tree-name').disabled = true; $('#settings-error').textContent = ''; $('#save-tree-name').textContent = '正在保存…';
    try { await settings({ name }); if (dialogSession($('#account-dialog')) === windowSession) await closeDialog($('#account-dialog')); toast('树名已保存，朋友打开就能看到'); }
    catch (error) { $('#settings-error').textContent = error.message; }
    finally { nameBusy = false; $('#save-tree-name').disabled = false; $('#save-tree-name').textContent = '保存树名'; onSettled(); }
  });
  $('#logout-button').addEventListener('click', async () => {
    if (!canChangeAccount()) return; const button = $('#logout-button'); button.disabled = true; logoutBusy = true; ++identityEpoch; onAuthStart();
    try { const result = await request('auth/logout', {}); pendingRecovery = null; updateSession(result, true); await onAuthenticated(result); await closeDialog($('#account-dialog')); toast('已退出，树和祝福会为你保留'); }
    catch (error) { toast(error.message || '暂时未能退出，请重试'); await onAuthenticated(session); }
    finally { logoutBusy = false; button.disabled = false; onSettled(); }
  });
  async function invite() {
    if (landing) return ownTree();
    const sequence = ++shareSequence;
    shareURL = treeURL(treeId); $('#share-url').value = shareURL;
    $('#share-status').textContent = ''; $('#copy-link').textContent = '复制链接，发给微信好友';
    $('#share-title').textContent = getState().tree?.isOwner ? '邀请朋友来你的树下' : '把这棵树分享给朋友';
    $('#share-description').textContent = /MicroMessenger/i.test(navigator.userAgent) ? '点微信右上角「…」分享给朋友，也可以复制下面的链接。好友打开就能留言，不用登录。' : '复制链接，粘贴到微信发给好友。对方打开就能留言，不用登录。';
    $('#native-share').hidden = !navigator.share; openDialog($('#share-dialog'));
    try { const data = await request('share?tree=' + encodeURIComponent(treeId)); if (sequence === shareSequence && data.url) { shareURL = data.url; $('#share-url').value = shareURL; } }
    catch { /* The current public tree URL remains usable. */ }
  }
  $('#share-button').addEventListener('click', invite);
  $('#account-invite').addEventListener('click', async () => { await closeDialog($('#account-dialog')); invite(); });
  $('#copy-link').addEventListener('click', async () => {
    try { await copy(shareURL, $('#share-url')); $('#share-status').textContent = '链接已复制，粘贴到微信发给朋友。'; $('#copy-link').textContent = '已复制，再复制一次'; }
    catch (error) { $('#share-status').textContent = error.message; }
  });
  $('#native-share').addEventListener('click', async () => {
    try { await navigator.share({ title: getState().tree?.name || '奶蛙圣诞树', text: '来这棵圣诞树，挂一句祝福吧，不用登录。', url: shareURL }); }
    catch (error) { if (error.name !== 'AbortError') $('#share-status').textContent = '可以复制上面的链接，发给微信好友。'; }
  });
  return {
    get session() { return session; },
    get busy() { return authBusy || logoutBusy || nameBusy; },
    async load() { const epoch = identityEpoch, result = await request('session'); if (epoch === identityEpoch) updateSession(result); return session; },
    update(next) { if ('viewerKey' in next) updateSession({ user: next.user, treeId: next.myTreeId, viewerKey: next.viewerKey }); else render(); },
    openAuth, ownTree, invite, render, treeURL,
  };
}
