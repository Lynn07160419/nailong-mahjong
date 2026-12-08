import { BASE_PATH, SECURITY_QUESTIONS } from './shared.js';
import { openDialog, closeDialog, dialogSession, enter, morphHeight, shake, swapText } from './motion.js';

const $ = selector => document.querySelector(selector);
const treeURL = id => { const url = new URL(BASE_PATH, location.origin); url.searchParams.set('tree', id); return url.href; };
const copy = async (value, field) => {
  if (navigator.clipboard) { try { await navigator.clipboard.writeText(value); return; } catch {} }
  const temporary = document.createElement('textarea'); temporary.value = value; temporary.setAttribute('aria-label', '复制内容');
  temporary.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0;width:1px;height:1px;';
  (field.closest('dialog[open]') || document.body).append(temporary); temporary.focus(); temporary.select();
  const copied = document.execCommand('copy'); temporary.remove();
  if (!copied) { field.focus(); field.select(); throw new Error('请长按选中的内容，选择复制。'); }
};

export function createPersonalExperience({ treeId, landing, getState, onIdentity, onAuthStart, onAuthenticated, onSettled, navigate, canChangeAccount, settings, toast }) {
  let session = { user: null, treeId: null, viewerKey: 'loading', needsSecurity: false };
  let mode = 'register', authBusy = false, legacyCode = false, legacyOffered = false, securityBusy = false, questionSequence = 0;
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
    const sameUser = previous.user?.id && previous.user.id === next.user?.id;
    session = { user: next.user ?? null, treeId: next.treeId ?? next.myTreeId ?? null, viewerKey: next.viewerKey || next.user?.id || 'guest',
      needsSecurity: next.needsSecurity ?? (sameUser ? previous.needsSecurity : false) };
    if (!controlled && previous.viewerKey !== 'loading' && previous.viewerKey !== session.viewerKey) identityEpoch++;
    if (previous.user?.id !== session.user?.id && $('#security-dialog').open) void closeDialog($('#security-dialog'));
    if (previous.viewerKey !== session.viewerKey) onIdentity(session, previous, { controlled });
    render(); promptSecurity();
  }
  function render() {
    const state = getState(), tree = state.tree, own = Boolean(tree?.isOwner), missing = Boolean(state.missing), button = $('#account-button');
    button.disabled = session.viewerKey === 'loading';
    // One name per place: 设置 on your own tree, 登录 on the front page before you have an account, 我的树 everywhere else.
    button.textContent = own ? '设置' : landing && !session.user ? '登录' : '我的树';
    if (session.viewerKey !== 'loading') document.body.classList.add('identity-ready');
    // On your own tree the big button already invites friends; one entry per action.
    $('#share-button').hidden = landing || own || missing;
    document.body.dataset.personalTree = String(Boolean(tree && tree.id !== 'shared'));
    $('#theme-heading').hidden = !own && !landing;
    $('#tree-themes').hidden = !own && !landing;
    const title = $('#tree-title'), name = missing ? '没有找到这棵树' : landing ? (session.user ? '你的圣诞树，已经种好' : '你的圣诞树，等你来种') : (own ? tree?.name : tree?.displayName || tree?.name) || '圣诞树';
    const signature = name + ':' + own;
    if (title.dataset.signature !== signature) {
      title.dataset.signature = signature;
      if (own) {
        const edit = document.createElement('button'); edit.className = 'title-edit'; edit.textContent = name;
        edit.setAttribute('aria-label', '修改树名，当前：' + name); edit.addEventListener('click', () => openAccount(true)); title.replaceChildren(edit);
      } else if (landing) title.innerHTML = `你的<span class="desktop-break"><br></span>圣诞树<span class="mobile-title-tail">，${session.user ? '已经种好' : '等你来种'}</span>`;
      else title.textContent = name;
      document.body.classList.toggle('long-tree-title', [...name].length > 14);
      document.title = landing ? '奶蛙圣诞小屋' : name + ' · 奶蛙圣诞小屋';
    }
    $('.intro-copy').textContent = missing ? '链接可能不完整，请朋友再发一次。' : landing ? (session.user ? '回到自己的树，给它起个喜欢的名字。' : '一人一棵，等微信好友来写祝福。') : own ? '把树发给朋友，收下冬天的祝福。' : '写一句祝福，挂在 TA 的树上。';
    $('#account-name').textContent = session.user ? '当前账号：' + session.user.username : '';
    $('#security-edit').textContent = session.needsSecurity ? '设置密保问题（还没设）' : '修改密保问题';
    $('#security-edit').classList.toggle('needs-attention', Boolean(session.needsSecurity));
  }
  function openAccount(focusName = false) {
    if (!session.user) return openAuth('login');
    if (!getState().tree?.isOwner) return navigate(treeURL(session.treeId));
    $('#tree-name').value = getState().tree.name; $('#settings-error').textContent = '';
    openDialog($('#account-dialog'));
    if (focusName) { $('#tree-name').focus(); $('#tree-name').select(); }
  }
  // Question pickers: the preset list plus a free-form question of one's own.
  function fillQuestions(select) {
    select.innerHTML = SECURITY_QUESTIONS.map(question => `<option>${question}</option>`).join('') + '<option value="custom">自己写一个问题…</option>';
    const custom = select.nextElementSibling;
    select.addEventListener('change', () => { custom.hidden = select.value !== 'custom'; custom.required = !custom.hidden; if (!custom.hidden) custom.focus(); });
  }
  fillQuestions($('#auth-question')); fillQuestions($('#security-question'));
  const chosenQuestion = select => select.value === 'custom' ? select.nextElementSibling.value.trim() : select.value;
  function authLabels() {
    const register = mode === 'register', recover = mode === 'recover', byCode = recover && legacyCode;
    const form = $('#auth-form'); form.dataset.mode = mode;
    $('#auth-title').textContent = register ? '创建我的树' : recover ? '找回我的树' : '回到我的树';
    $('#auth-description').textContent = register ? '创建后就有专属链接，朋友打开就能写祝福。' : byCode ? '用当时保存的旧找回码，重新设置密码。' : recover ? '回答密保问题，重新设置密码。' : '用原来的账号登录，树和祝福都还在。';
    $('#name-field').hidden = !register; $('#auth-name').required = register;
    if (register && !$('#auth-name').value) { try { const saved = JSON.parse(localStorage.getItem('naiwa-christmas-signature')); if (saved) $('#auth-name').value = saved; } catch {} }
    $('#auth-submit').textContent = register ? '创建我的树' : recover ? '重设密码并登录' : '登录';
    $('#password-label').textContent = mode === 'login' ? '密码' : recover ? '设置新密码' : '设置密码';
    $('#auth-password').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    $('#auth-password').minLength = mode === 'login' ? 1 : 8;
    $('#username-hint').hidden = !register; $('#password-hint').hidden = mode === 'login';
    $('#security-field').hidden = mode === 'login' || byCode;
    $('#question-choose').hidden = !register; $('#question-display').hidden = !recover;
    $('#answer-label').textContent = register ? '答案' : '你的答案'; $('#answer-hint').hidden = !register;
    $('#auth-answer').required = register || (recover && !byCode);
    $('#auth-question-custom').required = register && $('#auth-question').value === 'custom';
    $('#recovery-field').hidden = !byCode; $('#auth-recovery').required = byCode;
    $('#auth-switch').textContent = register ? '已有账号？登录' : recover ? '想起密码了，返回登录' : '还没有树？创建一个';
    $('#auth-forgot').hidden = mode !== 'login'; $('#auth-legacy').hidden = !recover || (!legacyCode && !legacyOffered);
    $('#auth-legacy').textContent = byCode ? '用密保问题找回' : '老账号？用找回码';
    $('#auth-error').textContent = '';
    if (recover && !byCode) loadQuestion();
  }
  // Shows the account's question; unknown names get a decoy from the server, so nothing is revealed here.
  async function loadQuestion() {
    const username = $('#auth-username').value.trim(), sequence = ++questionSequence, display = $('#recover-question');
    if (username.length < 2) { display.textContent = '输入账号后显示'; return; }
    display.textContent = '正在查找…';
    try { const result = await request('auth/question', { username }); if (sequence === questionSequence) display.textContent = result.question; }
    catch (error) { if (sequence === questionSequence) display.textContent = error.message; }
  }
  // The question follows the typed account name; nobody has to leave the field first.
  let questionTimer;
  $('#auth-username').addEventListener('input', () => { if (mode !== 'recover' || legacyCode) return; clearTimeout(questionTimer); questionTimer = setTimeout(loadQuestion, 350); });
  $('#auth-legacy').addEventListener('click', () => { legacyCode = !legacyCode; switchMode(); });
  function openAuth(next = 'register') {
    if (session.viewerKey === 'loading') { toast('还在打开，请稍等'); return; }
    if (authBusy) { toast('账号正在保存，马上就好'); return; }
    if (!canChangeAccount()) return;
    mode = next; legacyCode = false; legacyOffered = false; clearSecrets(); authLabels(); openDialog($('#auth-dialog')); $('#auth-title').focus({ preventScroll: true });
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
  // Switching between sign-up, log-in and recovery: the window glides to its new height, new fields fade in,
  // and a password typed for the old mode never carries over into the new one.
  function clearSecrets() {
    $('#auth-password').value = ''; $('#auth-password').type = 'password'; $('#show-password').textContent = '显示';
    $('#show-password').setAttribute('aria-pressed', 'false'); $('#show-password').setAttribute('aria-label', '显示密码');
  }
  function switchMode() {
    const before = new Set([...$('#auth-form').querySelectorAll('.field')].filter(field => !field.hidden));
    morphHeight($('#auth-form'), authLabels);
    for (const field of $('#auth-form').querySelectorAll('.field')) if (!field.hidden && !before.has(field)) enter(field, { translate: '0 6px' }, { delay: 60 });
  }
  $('#auth-switch').addEventListener('click', () => { mode = mode === 'register' || mode === 'recover' ? 'login' : 'register'; legacyCode = false; legacyOffered = false; clearSecrets(); switchMode(); });
  $('#auth-forgot').addEventListener('click', () => { mode = 'recover'; legacyCode = false; clearSecrets(); switchMode(); ($('#auth-username').value ? $('#auth-answer') : $('#auth-username')).focus(); });
  // The app's own words for missing fields, beside the field, instead of the browser's bubble.
  function firstEmpty(form) {
    for (const input of form.querySelectorAll('input,select')) {
      if (input.closest('[hidden]') || input.type === 'hidden' || !input.required) continue;
      if (!input.value.trim()) return input;
    }
    return null;
  }
  function labelOf(input) { return (input.labels?.[0]?.textContent || '这一项').trim(); }
  function showError(form, line, message, field = null) { morphHeight(form, () => { line.textContent = message; }); if (message) { shake(field || form.querySelector('[type="submit"]')); field?.focus(); } }
  $('#show-password').addEventListener('click', () => {
    const show = $('#auth-password').type === 'password'; $('#auth-password').type = show ? 'text' : 'password';
    $('#show-password').textContent = show ? '隐藏' : '显示'; $('#show-password').setAttribute('aria-pressed', String(show)); $('#show-password').setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
  });
  $('#auth-form').addEventListener('submit', async event => {
    event.preventDefault(); if (authBusy || !canChangeAccount()) return;
    const missingField = firstEmpty($('#auth-form'));
    if (missingField) { showError($('#auth-form'), $('#auth-error'), `请把「${labelOf(missingField)}」填上`, missingField); return; }
    if (mode !== 'login' && $('#auth-password').value.length < 8) { showError($('#auth-form'), $('#auth-error'), '密码至少 8 位', $('#auth-password')); return; }
    const currentMode = mode, windowSession = dialogSession($('#auth-dialog')), epoch = ++identityEpoch;
    let completed = false;
    const payload = { username: $('#auth-username').value.trim(), password: $('#auth-password').value };
    if (currentMode === 'register') { payload.question = chosenQuestion($('#auth-question')); payload.answer = $('#auth-answer').value; payload.name = $('#auth-name').value.trim(); }
    if (currentMode === 'recover') { if (legacyCode) payload.recoveryCode = $('#auth-recovery').value.trim(); else payload.answer = $('#auth-answer').value; }
    authBusy = true; onAuthStart(); if ($('#auth-error').textContent) showError($('#auth-form'), $('#auth-error'), '');
    $('#auth-submit').style.minWidth = $('#auth-submit').offsetWidth + 'px'; swapText($('#auth-submit'), currentMode === 'register' ? '正在种下你的树…' : '正在登录…');
    for (const el of $('#auth-form').querySelectorAll('input,button')) el.disabled = true;
    try {
      const result = await request('auth/' + currentMode, payload); if (epoch !== identityEpoch) return; updateSession(result, true);
      await onAuthenticated(result);
      if (epoch !== identityEpoch || result.user.id !== session.user?.id) return;
      const sameWindow = $('#auth-dialog').open && dialogSession($('#auth-dialog')) === windowSession;
      $('#auth-password').value = ''; $('#auth-recovery').value = ''; $('#auth-answer').value = ''; $('#auth-question-custom').value = '';
      render();
      // The toast offers the way to your tree only when you are not already standing on it.
      const onMine = result.treeId === treeId, welcome = currentMode === 'recover' ? '密码改好了，欢迎回来' : currentMode === 'register' ? '你的树种好了' : '欢迎回来';
      const say = () => onMine ? toast(welcome) : toast(welcome, currentMode === 'register' ? '去看看' : '我的树', ownTree);
      if (sameWindow) {
        await closeDialog($('#auth-dialog'));
        if (epoch !== identityEpoch || result.user.id !== session.user?.id) return;
        if (landing) navigate(treeURL(result.treeId)); else say();
      } else say();
      completed = true;
    } catch (error) {
      if (epoch !== identityEpoch) return;
      const message = ['TypeError', 'TimeoutError', 'AbortError'].includes(error.name) ? '网络不太稳，请再试一次。' : error.message;
      // A wrong answer during recovery is when an early account might need its old code: offer it then, not before.
      if (currentMode === 'recover' && !legacyCode && !legacyOffered) { legacyOffered = true; $('#auth-legacy').hidden = false; enter($('#auth-legacy'), { translate: '0 4px' }); }
      showError($('#auth-form'), $('#auth-error'), message);
      if (!$('#auth-dialog').open) toast(message, '继续', () => openAuth(currentMode));
      await onAuthenticated(session);
    } finally { authBusy = false; for (const el of $('#auth-form').querySelectorAll('input,button')) el.disabled = false; swapText($('#auth-submit'), mode === 'register' ? '创建我的树' : mode === 'recover' ? '重设密码并登录' : '登录'); $('#auth-submit').style.minWidth = ''; onSettled(completed); }
  });
  // Security question: set at sign-up; older accounts are asked once per visit to add one.
  function promptSecurity() {
    if (!session.user || !session.needsSecurity) return;
    const key = 'naiwa-security-asked:' + session.user.id;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch {}
    // A gentle reminder that never covers what the person is doing; the account window also keeps the entry.
    setTimeout(() => { if (session.needsSecurity) toast('给账号加一道密保，忘记密码也能找回', '去设置', openSecurity); }, 2400);
  }
  function openSecurity() {
    if (!session.user) return openAuth('login');
    $('#security-title').textContent = session.needsSecurity ? '给账号加一道密保' : '修改密保问题';
    $('#security-description').textContent = session.needsSecurity ? '以后忘记密码，回答这个问题就能回到自己的树。' : '换一个问题或答案，之后找回密码就用新的。';
    $('#security-error').textContent = ''; $('#security-answer').value = ''; $('#security-password').value = '';
    openDialog($('#security-dialog')); $('#security-title').focus({ preventScroll: true });
  }
  $('#security-form').addEventListener('submit', async event => {
    event.preventDefault(); if (securityBusy || !session.user) return;
    const missingField = firstEmpty($('#security-form'));
    if (missingField) { showError($('#security-form'), $('#security-error'), `请把「${labelOf(missingField)}」填上`, missingField); return; }
    const windowSession = dialogSession($('#security-dialog')), button = $('#security-submit');
    securityBusy = true; button.disabled = true; button.textContent = '正在保存…'; $('#security-error').textContent = '';
    try {
      const result = await request('auth/security', { username: session.user.username, password: $('#security-password').value, question: chosenQuestion($('#security-question')), answer: $('#security-answer').value });
      session.needsSecurity = Boolean(result.needsSecurity); render(); $('#security-password').value = ''; $('#security-answer').value = '';
      if (dialogSession($('#security-dialog')) === windowSession) await closeDialog($('#security-dialog'));
      toast('密保已保存，忘记密码时回答它就能找回');
    } catch (error) { showError($('#security-form'), $('#security-error'), ['TypeError', 'TimeoutError', 'AbortError'].includes(error.name) ? '网络不太稳，请再试一次。' : error.message); }
    finally { securityBusy = false; button.disabled = false; button.textContent = '保存密保'; onSettled(); }
  });
  $('#security-edit').addEventListener('click', async () => { await closeDialog($('#account-dialog')); openSecurity(); });
  $('#tree-settings-form').addEventListener('submit', async event => {
    event.preventDefault(); if (nameBusy) return;
    const name = $('#tree-name').value.trim(); if (!name) { showError($('#tree-settings-form'), $('#settings-error'), '给这棵树起个名字吧。', $('#tree-name')); return; }
    const windowSession = dialogSession($('#account-dialog')); nameBusy = true; $('#save-tree-name').disabled = true; $('#settings-error').textContent = ''; $('#save-tree-name').textContent = '正在保存…';
    try { await settings({ name }); if (dialogSession($('#account-dialog')) === windowSession) await closeDialog($('#account-dialog')); toast('树名已保存，朋友打开就能看到'); }
    catch (error) { $('#settings-error').textContent = error.message; }
    finally { nameBusy = false; $('#save-tree-name').disabled = false; $('#save-tree-name').textContent = '保存树名'; onSettled(); }
  });
  $('#logout-button').addEventListener('click', async () => {
    if (!canChangeAccount()) return; const button = $('#logout-button'); button.disabled = true; logoutBusy = true; ++identityEpoch; onAuthStart();
    try { const result = await request('auth/logout', {}); updateSession(result, true); await onAuthenticated(result); await closeDialog($('#account-dialog')); toast('已退出，树和祝福会为你保留'); }
    catch (error) { toast(error.message || '暂时未能退出，请重试'); await onAuthenticated(session); }
    finally { logoutBusy = false; button.disabled = false; onSettled(); }
  });
  // Inviting does the obvious part for you: the link is fetched ahead of time and copied on the same tap,
  // so the window opens already saying it is on your clipboard.
  let sharePrefetch = null;
  function prefetchShare() {
    if (landing || sharePrefetch) return;
    sharePrefetch = request('share?tree=' + encodeURIComponent(treeId)).then(data => { if (data.url) shareURL = data.url; }).catch(() => { sharePrefetch = null; });
  }
  async function invite() {
    if (landing) return ownTree();
    prefetchShare(); const ready = Boolean(shareURL);
    $('#share-url').value = shareURL; $('#share-url').placeholder = '正在准备链接…'; $('#native-share').hidden = !navigator.share;
    $('#share-description').textContent = /MicroMessenger/i.test(navigator.userAgent) ? '点右上角「…」发给朋友，或复制下面的链接。朋友打开就能写祝福，不用注册。' : '朋友打开链接就能写祝福，不用注册。';
    // Copy on the same tap only when the real public link is already known; never put a stand-in address on the clipboard.
    let copied = false; if (ready) { try { await copy(shareURL, $('#share-url')); copied = true; } catch {} }
    $('#share-status').textContent = copied ? '链接已复制，粘贴到微信发给朋友吧' : '';
    // Until the public link has arrived, the copy button waits instead of offering this device's own address.
    $('#copy-link').textContent = copied ? '再复制一次' : ready ? '复制链接' : '正在准备链接…'; $('#copy-link').disabled = $('#native-share').disabled = !ready;
    openDialog($('#share-dialog'));
    if (!ready) await waitForLink();
  }
  // Only the server knows the public address. If it cannot be reached, say so and offer to try again;
  // never hand out this device's own address as if it were the invitation.
  async function waitForLink() {
    $('#copy-link').disabled = $('#native-share').disabled = true; swapText($('#copy-link'), '正在准备链接…');
    prefetchShare(); try { await sharePrefetch; } catch {}
    if (shareURL) { $('#share-url').value = shareURL; swapText($('#share-status'), ''); $('#copy-link').disabled = $('#native-share').disabled = false; swapText($('#copy-link'), '复制链接'); return; }
    swapText($('#share-status'), '暂时没拿到邀请链接，网络好一点再试一次'); $('#copy-link').disabled = false; swapText($('#copy-link'), '再试一次');
  }
  $('#share-button').addEventListener('click', invite);
  $('#copy-link').addEventListener('click', async () => {
    if (!shareURL) { await waitForLink(); return; }
    try { await copy(shareURL, $('#share-url')); swapText($('#share-status'), '链接已复制，粘贴到微信发给朋友吧'); swapText($('#copy-link'), '再复制一次'); }
    catch (error) { swapText($('#share-status'), error.message); }
  });
  $('#native-share').addEventListener('click', async () => {
    if (!shareURL) return;
    try { await navigator.share({ title: getState().tree?.displayName || getState().tree?.name || '奶蛙圣诞树', text: '来这棵圣诞树写一句祝福吧，不用注册。', url: shareURL }); }
    catch (error) { if (error.name !== 'AbortError') swapText($('#share-status'), '可以复制上面的链接，发给微信好友。'); }
  });
  return {
    get session() { return session; },
    get busy() { return authBusy || logoutBusy || nameBusy || securityBusy; },
    async load() { const epoch = identityEpoch, result = await request('session'); if (epoch === identityEpoch) updateSession(result); prefetchShare(); return session; },
    update(next) { if ('viewerKey' in next) updateSession({ user: next.user, treeId: next.myTreeId, viewerKey: next.viewerKey }); else render(); },
    openAuth, ownTree, invite, render, treeURL,
  };
}
