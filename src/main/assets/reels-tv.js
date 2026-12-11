(() => {
  'use strict';
  const reelsPage = () => location.protocol === 'https:'
    && !location.username && !location.password && (!location.port || location.port === '443')
    && ['www.instagram.com', 'instagram.com'].includes(location.hostname)
    && /^\/(?:reels\/?|reels?\/[A-Za-z0-9_-]+\/?|reel\/[A-Za-z0-9_-]+\/embed\/)$/.test(location.pathname);
  if (!reelsPage() || window.top !== window || window.TVReels) return;

  const unsupported = type => /(?:vp0?9|vp9|av01|av1|hev1|hvc1|hevc|video\/webm)/i.test(String(type));
  const canPlayType = HTMLMediaElement.prototype.canPlayType;
  HTMLMediaElement.prototype.canPlayType = function(type) {
    return reelsPage() && unsupported(type) ? '' : canPlayType.apply(this, arguments);
  };
  if (window.MediaSource) {
    const supported = MediaSource.isTypeSupported;
    MediaSource.isTypeSupported = function(type) {
      return reelsPage() && unsupported(type) ? false : supported.apply(this, arguments);
    };
    const add = MediaSource.prototype.addSourceBuffer;
    MediaSource.prototype.addSourceBuffer = function(type) {
      if (reelsPage() && unsupported(type)) throw new DOMException('Unsupported television video format', 'NotSupportedError');
      return add.apply(this, arguments);
    };
  }
  if (navigator.mediaCapabilities && navigator.mediaCapabilities.decodingInfo) {
    const capabilities = navigator.mediaCapabilities;
    const decodingInfo = capabilities.decodingInfo;
    capabilities.decodingInfo = function(config) {
      return reelsPage() && config && config.video && unsupported(config.video.contentType)
        ? Promise.resolve({supported: false, smooth: false, powerEfficient: false}) : decodingInfo.apply(this, arguments);
    };
  }

  let reported = '';
  let changingFrom = '';
  let changeStarted = 0;
  const switchWindow = 5000;
  const sourceSettle = 650;
  let reportedLike = '';
  let lastLikeAnchor = null;
  const likeCardOwners = new WeakMap();
  const likeClicks = new Map();
  let pendingAction = null;
  const likeLabels = /^(Like|Unlike|赞|赞了|已赞|取消赞|点赞|取消点赞)$/i;
  const unlikeLabels = /^(Unlike|赞了|已赞|取消赞|取消点赞)$/i;
  const moreLabels = /^(More|More options|更多|更多选项)$/i;
  const seen = new WeakSet();
  const sourceOwners = new Map();
  let sourceCandidate = null;
  let changingMedia = null;
  function pauseWebMedia(media) {
    if (!media.muted) media.muted = true;
    if (!media.paused) media.pause();
  }
  document.addEventListener('play', event => {
    if (!reelsPage()) return;
    const media = event.target;
    if (media && typeof media.pause === 'function') pauseWebMedia(media);
  }, true);
  function visibleArea(node) {
    const r = node.getBoundingClientRect();
    const area = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0))
      * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    if (area === 0) return 0;
    const style = getComputedStyle(node);
    return style.visibility === 'hidden' || style.display === 'none' ? 0 : area;
  }
  function video() {
    let current = null, area = 0;
    for (const v of document.querySelectorAll('video')) {
      const visible = visibleArea(v);
      if (visible > area) { current = v; area = visible; }
    }
    return current;
  }
  function container(v) {
    const article = v.closest('article');
    if (article && [...article.querySelectorAll('button,[role="button"]')].some(node =>
        controlLabel(node).some(label => likeLabels.test(label) || moreLabels.test(label)))) return article;
    for (let p = v.parentElement; p && p !== document.body; p = p.parentElement) {
      if (p.querySelectorAll('video').length === 1
          && [...p.querySelectorAll('button,[role="button"]')].some(node => controlLabel(node).some(
            label => likeLabels.test(label) || moreLabels.test(label)))) return p;
    }
    return v.parentElement;
  }
  function canonical(value) {
    try {
      const u = new URL(value, location.href);
      const match = u.pathname.match(/^\/reels?\/([A-Za-z0-9_-]+)\/?$/)
        || u.pathname.match(/^\/reel\/([A-Za-z0-9_-]+)\/embed\/?$/);
      return u.protocol === 'https:' && !u.username && !u.password && (!u.port || u.port === '443')
        && ['www.instagram.com', 'instagram.com'].includes(u.hostname) && match
        ? 'https://www.instagram.com/reel/' + match[1] + '/' : '';
    } catch (_) { return ''; }
  }
  function reelUrl(v, scope = container(v)) {
    const links = [...scope.querySelectorAll('a[href]')].map(a => canonical(a.href)).filter(Boolean);
    const unique = [...new Set(links)];
    if (unique.length === 1) return unique[0];
    return canonical(location.href);
  }
  function controlLabel(button) {
    const labels = [button.getAttribute('aria-label'),
      ...[...button.querySelectorAll('svg[aria-label]')].filter(node => visibleArea(node) > 0)
        .map(node => node.getAttribute('aria-label'))].filter(Boolean).map(label => label.trim());
    return labels.length ? [...new Set(labels)] : [(button.textContent || '').trim()];
  }
  function controlRailLink(link, reel) {
    if (!reel) return false;
    if (canonical(link.href) === reel) return true;
    try {
      const url = new URL(link.href, location.href);
      return url.protocol === 'https:' && !url.username && !url.password && (!url.port || url.port === '443')
        && ['www.instagram.com', 'instagram.com'].includes(url.hostname)
        && /^\/reels\/audio\/[0-9]+\/?$/.test(url.pathname);
    } catch (_) { return false; }
  }
  function actionRail(node, reel) {
    if ([...node.querySelectorAll('a[href]')].some(link => !controlRailLink(link, reel))) return false;
    const labels = [...node.querySelectorAll('button,[role="button"]')]
      .filter(control => visibleArea(control) > 0).flatMap(controlLabel);
    return labels.some(label => /^(Comment|评论)$/i.test(label))
      && labels.some(label => /^(Share|Share Post|分享|分享帖子)$/i.test(label));
  }
  function sameControlScope(v, button, scope, reel) {
    const article = v.closest('article');
    if (button.closest('[role="dialog"],[role="menu"]') !== v.closest('[role="dialog"],[role="menu"]')) return false;
    if (button.closest('article') !== article) {
      // In the desktop grid the official action rail can be a sibling of the player's article.
      if (!article || button.closest('article') || scope === article) return false;
      for (let p = button.parentElement; p && p !== scope && !p.querySelector('video'); p = p.parentElement) {
        if (actionRail(p, reel)) return true;
      }
      return false;
    }
    const list = button.closest('ul,ol,[role="list"]');
    if (list !== v.closest('ul,ol,[role="list"]')) {
      if (!list || list.querySelector('video') || /^(Comments|评论|留言)$/i.test(list.getAttribute('aria-label') || '')
          || !actionRail(list, reel)) return false;
    } else if (button.closest('li,[role="listitem"]') !== v.closest('li,[role="listitem"]')) return false;
    for (let parent = button.parentElement; parent && parent !== scope; parent = parent.parentElement) {
      if (parent.querySelector('a[href]') && !parent.querySelector('video')
          && [...parent.querySelectorAll('a[href]')].some(link => !controlRailLink(link, reel))) return false;
      if (actionRail(parent, reel)) return true;
    }
    return button.parentElement === scope;
  }
  function currentControls(v, labels, scope = container(v), reel = reelUrl(v, scope)) {
    if (!scope || scope.querySelectorAll('video').length !== 1) return [];
    return [...scope.querySelectorAll('button,[role="button"]')].filter(button => {
      const names = controlLabel(button);
      return names.length > 0 && names.every(name => labels.test(name)) && visibleArea(button) > 0
        && sameControlScope(v, button, scope, reel);
    });
  }
  function likeButton(anchor) {
    const buttons = currentControls(anchor.video, likeLabels, anchor.scope, anchor.reel)
      .filter(button => !button.closest('[aria-hidden="true"],[hidden]'));
    return buttons.length === 1 ? buttons[0] : null;
  }
  function likeState(button) {
    if (!button || !enabled(button) || button.getAttribute('aria-busy') === 'true') return '';
    const states = new Set(controlLabel(button).map(label => unlikeLabels.test(label) ? 'liked' : 'unliked'));
    if (states.size !== 1) return '';
    const state = [...states][0];
    const pressed = button.getAttribute('aria-pressed');
    if (pressed === null) return state;
    if (pressed !== 'true' && pressed !== 'false' || state === 'liked' && pressed === 'false') return '';
    // Like/赞/点赞 can be a fixed toggle name; Unlike/已赞 are explicit active-state labels.
    return pressed === 'true' ? 'liked' : 'unliked';
  }
  function enabled(button) {
    return !button.disabled && button.getAttribute('aria-disabled') !== 'true' && !button.closest('[inert]');
  }
  function loginDialog() {
    return [...document.querySelectorAll('[role="dialog"]')].some(dialog => visibleArea(dialog) > 0
      && [...dialog.querySelectorAll('button,a,[role="button"]')]
        .some(button => /^(Log in|Login|登录|登入|Verify identity|验证身份|确认身份)$/i.test(
          (button.textContent || '').trim())));
  }
  function actionIdentity(v, scope = v && container(v)) {
    if (!scope || scope.querySelectorAll('video').length !== 1) return null;
    const urls = new Set([...scope.querySelectorAll('a[href]')].map(a => canonical(a.href)).filter(Boolean));
    const route = canonical(location.href);
    const permalink = urls.size === 1 ? urls.values().next().value : '';
    if (urls.size > 1 || permalink && route && permalink !== route || !permalink && !route) return null;
    return {scope, reel: permalink || route, permalink};
  }
  function actionReel(v) {
    const identity = actionIdentity(v);
    return identity ? identity.reel : '';
  }
  function likeAnchor(v, identity = actionIdentity(v)) {
    if (!identity || v.closest('[aria-hidden="true"],[hidden],[inert]')
        || v.currentSrc && v.src && v.currentSrc !== v.src) return null;
    const {scope, reel, permalink} = identity;
    const source = v.currentSrc || v.src || '';
    if (source && sourceOwners.has(source) && sourceOwners.get(source) !== reel) return null;
    const card = likeCardOwners.get(scope);
    const previous = card || lastLikeAnchor;
    // A recycled card needs its own matching permalink before it can act for a new URL.
    if (card && card.reel !== reel && (!permalink || source && source === card.source)) return null;
    if (previous && previous.reel === reel && !permalink && (previous.source ? source !== previous.source
        : scope !== previous.scope || v !== previous.video)) return null;
    const anchor = {scope, reel, permalink, video: v, source};
    likeCardOwners.set(scope, anchor);
    lastLikeAnchor = anchor;
    return anchor;
  }
  function actionAllowed(op = null, ignoreMenus = false) {
    if (!reelsPage() || document.hidden || window.__reelsTvPaused || changingFrom || loginDialog()) return false;
    if (ignoreMenus) return true;
    const menus = visibleMenus();
    if (!menus.length) return true;
    return !!op && op.action === 'notInterested' && menus.length === 1
      && (op.menu ? menus[0] === op.menu : !op.menus.has(menus[0]));
  }
  function sameActionReel(op, ignoreMenus = false) {
    return actionAllowed(op, ignoreMenus) && location.pathname === op.path && video() === op.video
      && container(op.video) === op.scope && actionReel(op.video) === op.reel
      && (op.video.currentSrc || op.video.src || '') === op.source;
  }
  function sameLikePage(op) {
    return location.pathname === op.path && actionAllowed(op, true);
  }
  function cancelActions() { pendingAction = null; reported = ''; reportedLike = ''; }
  function publishLike(url, heart) {
    if (pendingAction || !window.ReelsTv || typeof ReelsTv.likeState !== 'function') return;
    const likeReport = heart ? url + heart : '';
    if (reportedLike === likeReport) return;
    reportedLike = likeReport;
    if (heart) ReelsTv.likeState(url, heart === 'liked');
  }
  function actionResult(op, outcome, preferenceConfirmed = false) {
    if (pendingAction !== op) return;
    const allowed = op.action === 'like' ? sameLikePage(op) : preferenceConfirmed ? actionAllowed(op)
      : sameActionReel(op, outcome === 'unavailable' || outcome === 'unconfirmed');
    if (!allowed) { cancelActions(); return; }
    pendingAction = null;
    if (op.action === 'like') reportedLike = '';
    if (window.ReelsTv && typeof ReelsTv.actionResult === 'function') {
      ReelsTv.actionResult(op.action, op.reel, outcome, op.requestId);
    }
    if (op.action === 'like' && actionAllowed()) {
      const anchor = likeAnchor(video());
      if (likeStillCurrent(op, anchor)) publishLike(anchor.reel, likeState(likeButton(anchor)));
    }
  }
  function beginAction(action, expectedReel, requestId) {
    if (!actionAllowed() || typeof requestId !== 'string' || !requestId || pendingAction) return null;
    const v = video();
    const anchor = action === 'like' ? likeAnchor(v) : null;
    const reel = action === 'like' ? anchor && anchor.reel : actionReel(v);
    if (!reel || expectedReel !== reel) return null;
    const op = {action, reel, requestId, video: v, scope: container(v), path: location.pathname,
      source: v.currentSrc || v.src || '', started: Date.now(), anchor};
    pendingAction = op;
    return op;
  }
  function visibleMenus() {
    return [...document.querySelectorAll('[role="dialog"],[role="menu"]')]
      .filter(node => visibleArea(node) > 0)
      .filter(node => !node.parentElement.closest('[role="dialog"],[role="menu"]'));
  }
  const preferenceFeedback = /^(We'll show (?:you )?fewer (?:posts|reels) like this\.?|Post hidden\.?|Reel hidden\.?|帖子已隐藏|已隐藏帖子|已隐藏视频|我们将减少显示此类帖子|我们会减少推荐此类帖子)[。！!]?$/i;
  function feedback() {
    return new Map([...document.querySelectorAll('[role="status"],[role="alert"],[aria-live="polite"],[aria-live="assertive"]')]
      .filter(node => visibleArea(node) > 0).map(node => [node, (node.textContent || '').trim()]));
  }
  function confirmPreference(op) {
    if (pendingAction !== op || op.action !== 'notInterested' || !op.optionClicked || !actionAllowed(op)) return false;
    const confirmed = [...feedback()].some(([, text]) => preferenceFeedback.test(text)
      && !op.feedbackTexts.has(text));
    const removed = ![...document.querySelectorAll('video')].includes(op.video)
      && ![...document.querySelectorAll('video')].some(v => visibleArea(v) > 0 && actionReel(v) === op.reel);
    if (!confirmed && !removed) return false;
    actionResult(op, 'submitted', true);
    return true;
  }
  function likeStillCurrent(op, anchor) {
    const initial = op.anchor;
    // A matching card permalink can vouch for a new media node or source after a rerender.
    return anchor && anchor.reel === op.reel && (anchor.permalink || anchor.scope === initial.scope
      && anchor.source === initial.source && (anchor.video === initial.video || anchor.source));
  }
  function observeLike(op) {
    if (pendingAction !== op) return;
    if (!sameLikePage(op)) { cancelActions(); return; }
    if (!actionAllowed(op)) { actionResult(op, 'unconfirmed'); return; }
    const v = video();
    const identity = actionIdentity(v);
    if (identity && identity.reel !== op.reel) { cancelActions(); return; }
    const anchor = likeAnchor(v);
    const button = likeStillCurrent(op, anchor) ? likeButton(anchor) : null;
    const state = likeState(button);
    const now = Date.now();
    if (state && state !== op.before) {
      const previous = op.observed;
      if (!previous || previous.button !== button || previous.video !== anchor.video || previous.scope !== anchor.scope
          || previous.source !== anchor.source || previous.state !== state) {
        op.observed = {button, video: anchor.video, scope: anchor.scope, source: anchor.source, state, since: now};
      } else if (now - previous.since >= 600) { actionResult(op, state); return; }
    } else op.observed = null;
    if (now - op.started >= 4000) { actionResult(op, 'unconfirmed'); return; }
    setTimeout(() => observeLike(op), 150);
  }
  function observeAction(op) {
    if (pendingAction !== op) return;
    if (op.action === 'notInterested' && op.optionClicked) {
      if (confirmPreference(op)) { report(); return; }
      if (actionAllowed(op) && !sameActionReel(op, true)) {
        if (Date.now() - op.started < 4000) setTimeout(() => observeAction(op), 150);
        else { cancelActions(); report(); }
        return;
      }
    }
    if (!sameActionReel(op, true)) { cancelActions(); return; }
    if (!actionAllowed(op)) { actionResult(op, 'unavailable'); return; }
    if (!op.optionClicked) {
      const menus = visibleMenus().filter(menu => !op.menus.has(menu));
      if (menus.length > 1) { actionResult(op, 'unavailable'); return; }
      if (menus.length === 1) {
        op.menu = menus[0];
        const options = [...menus[0].querySelectorAll('button,[role="button"],[role="menuitem"]')]
          .filter(node => visibleArea(node) > 0 && controlLabel(node).every(
            label => /^(Not interested|不感兴趣)$/i.test(label)));
        if (options.length > 1 || options.length === 1 && !enabled(options[0])) {
          actionResult(op, 'unavailable'); return;
        }
        if (options.length === 1) {
          op.feedbackTexts = new Set(feedback().values());
          op.optionClicked = true;
          options[0].click();
          if (pendingAction !== op) return;
          if (confirmPreference(op)) { report(); return; }
          if (!sameActionReel(op)) {
            setTimeout(() => observeAction(op), 150);
            return;
          }
        }
      }
    }
    if (Date.now() - op.started >= 4000) {
      actionResult(op, op.action === 'notInterested' && !op.optionClicked ? 'unavailable' : 'unconfirmed');
      return;
    }
    setTimeout(() => observeAction(op), 150);
  }
  function settledSource(v, url) {
    const source = v.currentSrc || v.src || '';
    if (!source || !url || v.currentSrc && v.src && v.currentSrc !== v.src
        || sourceOwners.has(source) && sourceOwners.get(source) !== url
        || changingMedia && changingMedia.reel !== url && changingMedia.node === v && changingMedia.source === source) {
      sourceCandidate = null;
      return '';
    }
    if (!sourceCandidate || sourceCandidate.node !== v || sourceCandidate.url !== url
        || sourceCandidate.source !== source) {
      const candidate = sourceCandidate = {node: v, url, source, since: Date.now()};
      setTimeout(() => { if (sourceCandidate === candidate) report(); }, sourceSettle);
      return '';
    }
    if (Date.now() - sourceCandidate.since < sourceSettle) return '';
    sourceOwners.set(source, url);
    if (sourceOwners.size > 16) sourceOwners.delete(sourceOwners.keys().next().value);
    changingMedia = null;
    return source;
  }
  function report() {
    if (pendingAction && pendingAction.action === 'notInterested' && pendingAction.optionClicked) {
      const op = pendingAction;
      if (!confirmPreference(op) && actionAllowed(op) && !sameActionReel(op, true)) return;
    }
    if (pendingAction && !(pendingAction.action === 'like' ? sameLikePage(pendingAction)
        : sameActionReel(pendingAction, true))) cancelActions();
    if (!reelsPage()) return;
    document.querySelectorAll('video,audio').forEach(pauseWebMedia);
    if (document.hidden || window.__reelsTvPaused) return;
    if (loginDialog() && window.ReelsTv && typeof ReelsTv.loginRequired === 'function') {
      sourceCandidate = null;
      ReelsTv.loginRequired();
      return;
    }
    const v = video();
    if (v) {
      v.style.setProperty('object-fit', 'contain', 'important');
      if (!seen.has(v)) {
        seen.add(v);
        ['play', 'pause', 'loadstart', 'loadedmetadata', 'loadeddata', 'emptied', 'error', 'ended']
          .forEach(name => v.addEventListener(name, report));
      }
    }
    const scope = v && container(v);
    const url = v ? reelUrl(v, scope) : canonical(location.href);
    if (!v || !url) sourceCandidate = null;
    // An address-bar change alone does not identify a video still using the previous source.
    const oldCard = changingMedia && v && url !== changingMedia.reel
      && changingMedia.source === (v.currentSrc || v.src || '') && !actionIdentity(v, scope)?.permalink;
    if (changingFrom) {
      const route = canonical(location.href);
      const moved = v && url && url !== changingFrom && (!route || url === route) && !oldCard;
      if (!moved && Date.now() - changeStarted < switchWindow) return;
      changingFrom = '';
      if (!moved && (!v || !url || route && url !== route)) return;
    }
    if (oldCard) return;
    const identity = v && actionIdentity(v, scope);
    const mayAct = !!v && !!url && actionAllowed();
    const anchor = mayAct ? likeAnchor(v, identity) : null;
    if (pendingAction && pendingAction.action === 'like' && url && url !== pendingAction.reel) cancelActions();
    const like = anchor && anchor.reel === url ? likeButton(anchor) : null;
    const heart = likeState(like);
    const state = [url, heart === 'liked', !!url, !!v && !v.paused && !v.ended && !v.error];
    const encoded = JSON.stringify(state);
    // The feed can briefly report no Reel while its card rerenders; do not clear the pending native request.
    if ((url || !pendingAction || pendingAction.action !== 'like') && encoded !== reported
        && window.ReelsTv && typeof ReelsTv.state === 'function') {
      reported = encoded;
      ReelsTv.state(...state);
    }
    publishLike(url, heart);
    if (!visibleMenus().length && window.ReelsTv && typeof ReelsTv.controls === 'function') {
      const identified = identity?.reel === url;
      const menus = identified ? currentControls(v, moreLabels, scope, url) : [];
      const available = mayAct && identified;
      const capabilities = [!!heart, available && menus.length === 1 && enabled(menus[0])];
      const labels = [];
      if (identified) {
        for (const icon of scope.querySelectorAll('svg[aria-label]')) {
          if (visibleArea(icon) <= 0 || icon.closest('article') !== v.closest('article')
              || icon.closest('[role="dialog"],[role="menu"]') !== v.closest('[role="dialog"],[role="menu"]')) continue;
          const label = (icon.getAttribute('aria-label') || '').replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, 64);
          if (!label || labels.includes(label) || JSON.stringify([...labels, label]).length > 1200) continue;
          labels.push(label);
          if (labels.length === 16) break;
        }
      }
      ReelsTv.controls(JSON.stringify(labels), ...capabilities);
    }
    if (v && url && window.ReelsTv && typeof ReelsTv.source === 'function') {
      const source = settledSource(v, url);
      if (source) ReelsTv.source(url, source);
    }
  }
  function checkSwitch(started) {
    if (changeStarted !== started || !changingFrom || !reelsPage()
        || document.hidden || window.__reelsTvPaused) return;
    report();
    if (changingFrom && changeStarted === started)
      setTimeout(() => checkSwitch(started), Date.now() - started < 1000 ? 100 : 250);
  }
  function change(direction, expectedReel) {
    if (pendingAction && pendingAction.action === 'notInterested') return false;
    if (!actionAllowed() || /\/embed\/?$/.test(location.pathname)) return false;
    const label = direction < 0 ? /^(Go to previous reels?|前往上一条 Reels)$/i
      : /^(Go to next reels?|前往下一条 Reels)$/i;
    const button = [...document.querySelectorAll('button[aria-label],[role="button"][aria-label]')]
      .find(node => label.test(node.getAttribute('aria-label') || '') && visibleArea(node) > 0
        && !node.disabled && node.getAttribute('aria-disabled') !== 'true');
    if (!button) return false;
    const v = video();
    const from = v ? reelUrl(v) : canonical(location.href);
    if (!from || expectedReel && expectedReel !== from) return false;
    cancelActions();
    changingFrom = from;
    changingMedia = v ? {reel: from, node: v, source: v.currentSrc || v.src || ''} : null;
    if (changingFrom && changingMedia && changingMedia.source && !sourceOwners.has(changingMedia.source)) {
      sourceOwners.set(changingMedia.source, changingFrom);
      if (sourceOwners.size > 16) sourceOwners.delete(sourceOwners.keys().next().value);
    }
    sourceCandidate = null;
    const started = changeStarted = Date.now();
    button.click();
    setTimeout(() => checkSwitch(started), 100);
    return true;
  }
  window.TVReels = {
    previous: expectedReel => change(-1, expectedReel),
    next: expectedReel => change(1, expectedReel),
    like: (expectedReel, requestId) => {
      const now = Date.now();
      for (const [reel, at] of likeClicks) if (now - at >= 2000) likeClicks.delete(reel);
      if (likeClicks.has(expectedReel)) return false;
      const op = beginAction('like', expectedReel, requestId);
      if (!op) return false;
      const button = likeButton(op.anchor);
      op.before = likeState(button);
      if (!op.before) { actionResult(op, 'unavailable'); return false; }
      likeClicks.set(op.reel, now);
      button.click();
      setTimeout(() => observeLike(op), 150);
      return true;
    },
    notInterested: (expectedReel, requestId) => {
      const op = beginAction('notInterested', expectedReel, requestId);
      if (!op) return false;
      const buttons = currentControls(op.video, moreLabels);
      op.menus = new Set(visibleMenus());
      if (buttons.length !== 1 || !enabled(buttons[0]) || op.menus.size) {
        actionResult(op, 'unavailable'); return false;
      }
      buttons[0].click();
      setTimeout(() => observeAction(op), 150);
      return true;
    },
    cancelActions,
    state: report
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelActions(); });
  ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach(name => document.addEventListener(name, event => {
    if (event.isTrusted) cancelActions();
  }, true));
  window.addEventListener('pagehide', cancelActions);
  window.addEventListener('popstate', cancelActions);
  window.addEventListener('hashchange', cancelActions);
  setInterval(report, 500);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', report, {once: true});
  else report();
})();
