// 动态摇杆、独立转向手势和可镜像的拇指按键。
// 摇杆几何
const JOY_MAX = 54; // 摇杆最大位移（px）
const JOY_DEAD = 8; // 死区（px）
const SPRINT_ON = 0.85; // 推程超过此比例触发疾跑
const SPRINT_OFF = 0.7; // 回落到此比例以下取消疾跑（回滞，避免边界抖动）
const TOUCH_PAD = 28; // 滑动跟手容差（px），约半根手指宽

export function setupTouch(input, onLook, opts = {}) {
  if (!('ontouchstart' in window) && navigator.maxTouchPoints === 0) return null;
  // 诊断计数器：便于在真机/模拟器上确认触控事件是否到达
  window.__touchDebug = {
    ready: false,
    fire: 0,
    jump: 0,
    ads: 0,
    use: 0,
    reload: 0,
    joy: 0,
    joyMoves: 0,
    joyDX: 0,
    joyDY: 0,
    look: 0,
    lookMoves: 0,
    lookDX: 0,
    lookDY: 0,
    switch: 0,
    grenade: 0,
    crouch: 0,
    shop: 0,
    score: 0,
    chat: 0,
    skill: 0,
    fullscreen: 0,
    sprint: 0,
  };
  const settings = opts.settings || {};
  const buzz = (ms) => {
    if (settings.haptics !== false && navigator.vibrate) navigator.vibrate(ms);
  };
  const ui = document.createElement('div');
  ui.id = 'touch-ui';
  ui.innerHTML = `
    <div class="zone" id="look-zone"></div>
    <div class="zone" id="joy-zone">
      <div id="joy-base"><div id="joy-knob"></div></div>
    </div>
    <div id="btn-cluster">
      <div class="zone touch-btn hidden" id="skill-btn"><span class="btn-label">加速</span></div>
      <div class="zone touch-btn" id="fire-btn"><span class="btn-label">射击</span></div>
      <div class="zone touch-btn" id="use-btn"><span class="btn-label">互动</span></div>
      <div class="zone touch-btn" id="switch-btn"><span class="btn-label">切枪</span></div>
      <div class="zone touch-btn" id="grenade-btn"><span class="btn-label">手雷</span></div>
      <div class="zone touch-btn" id="jump-btn"><span class="btn-label">跳跃</span></div>
      <div class="zone touch-btn" id="ads-btn"><span class="btn-label">开镜</span></div>
      <div class="zone touch-btn" id="crouch-btn"><span class="btn-label">蹲伏</span></div>
      <div class="zone touch-btn" id="reload-btn"><span class="btn-label">换弹</span></div>
    </div>
    <div id="touch-topbar">
      <div class="zone touch-btn top-btn" id="fullscreen-btn"><span class="btn-label">⛶</span></div>
      <div class="zone touch-btn top-btn" id="score-btn"><span class="btn-label">计分</span></div>
      <div class="zone touch-btn top-btn" id="chat-btn"><span class="btn-label">聊天</span></div>
      <div class="zone touch-btn top-btn" id="shop-btn"><span class="btn-label">商店</span></div>
    </div>
    <div id="rotate-hint" class="hidden">建议横屏游玩以获得更宽视野 <b id="rotate-hint-close">×</b></div>
  `;
  document.body.classList.add('touch-playing');
  document.getElementById('app').appendChild(ui);

  const joyZone = document.getElementById('joy-zone');
  const joyBase = document.getElementById('joy-base');
  const knob = document.getElementById('joy-knob');
  const lookZone = document.getElementById('look-zone');
  const $btn = (id) => document.getElementById(id);
  const fireBtn = $btn('fire-btn');
  const jumpBtn = $btn('jump-btn');
  const adsBtn = $btn('ads-btn');
  const useBtn = $btn('use-btn');
  const reloadBtn = $btn('reload-btn');
  const switchBtn = $btn('switch-btn');
  const grenadeBtn = $btn('grenade-btn');
  const crouchBtn = $btn('crouch-btn');
  const shopBtn = $btn('shop-btn');
  const scoreBtn = $btn('score-btn');
  const chatBtn = $btn('chat-btn');
  const skillBtn = $btn('skill-btn');
  const fullscreenBtn = $btn('fullscreen-btn');
  const rotateHint = $btn('rotate-hint');

  let joyId = null;
  let joyOrigin = { x: 0, y: 0 };
  let lookId = null;
  let lookLast = { x: 0, y: 0 };
  let sprinting = false;

  // Keep the thumb over the knob. Slide the origin only beyond full travel,
  // so reversing direction does not require retracing a long sprint gesture.
  const setJoy = (x, y) => {
    const dx = x - joyOrigin.x;
    const dy = y - joyOrigin.y;
    window.__touchDebug.joyMoves++;
    window.__touchDebug.joyDX += dx;
    window.__touchDebug.joyDY += dy;
    const len = Math.hypot(dx, dy);
    const scale = JOY_MAX / Math.max(JOY_MAX, len);
    const nx = dx * scale;
    const nz = dy * scale;
    joyOrigin = { x: x - nx, y: y - nz };
    const zr = joyZone.getBoundingClientRect();
    joyBase.style.transform = `translate(${joyOrigin.x - zr.left}px, ${joyOrigin.y - zr.top}px) translate(-50%, -50%)`;
    knob.style.transform = `translate(calc(-50% + ${nx}px), calc(-50% + ${nz}px))`;
    if (len < JOY_DEAD) {
      input.mvTouch = [0, 0, 0, 0];
      input.mvMag = 0;
      setSprint(false);
      return;
    }
    // Suppress small lateral drift without changing the host's four-way bit protocol.
    const threshold = Math.min(len, JOY_MAX) * 0.34;
    input.mvTouch = [+(nz < -threshold), +(nz > threshold), +(nx < -threshold), +(nx > threshold)];
    const mag = Math.min(1, len / JOY_MAX);
    input.mvMag = mag;
    // 推满且朝前 → 疾跑。物理层的疾跑条件本就要求 mv[0]（前进），
    // 因此后退/侧移推满不触发，符合直觉。
    if (mag > SPRINT_ON && input.mvTouch[0]) setSprint(true);
    else if (mag < SPRINT_OFF || !input.mvTouch[0]) setSprint(false);
  };

  // 疾跑状态同步到 input 与摇杆外观（让自动疾跑可被感知）
  const setSprint = (on) => {
    if (sprinting === on) return;
    sprinting = on;
    input.sprintTouch = on;
    joyBase.classList.toggle('sprinting', on);
    if (on) {
      window.__touchDebug.sprint++;
      buzz(18);
    }
  };

  // 摇杆待机态：回到左下角提示圈位置（不显示在起手处，避免留残影）
  const idleJoy = () => {
    joyZone.classList.remove('active');
    joyBase.style.transform = '';
    knob.style.transform = 'translate(-50%, -50%)';
    input.mvTouch = [0, 0, 0, 0];
    input.mvMag = 0;
    setSprint(false);
  };

  // 热区内任意落点即摇杆原点。
  joyZone.addEventListener(
    'touchstart',
    (e) => {
      e.preventDefault();
      if (joyId !== null) return; // 已在操控中，忽略第二根手指
      const t = e.changedTouches[0];
      window.__touchDebug.joy++;
      joyId = t.identifier;
      joyOrigin = { x: t.clientX, y: t.clientY };
      joyZone.classList.add('active');
      setJoy(joyOrigin.x, joyOrigin.y);
    },
    { passive: false }
  );
  joyZone.addEventListener(
    'touchmove',
    (e) => {
      const t = [...e.changedTouches].find((x) => x.identifier === joyId);
      if (!t) return;
      e.preventDefault();
      setJoy(t.clientX, t.clientY);
    },
    { passive: false }
  );
  const joyEnd = (e) => {
    if ([...e.changedTouches].some((x) => x.identifier === joyId)) {
      joyId = null;
      idleJoy();
    }
  };
  joyZone.addEventListener('touchend', joyEnd);
  joyZone.addEventListener('touchcancel', joyEnd);
  idleJoy();

  lookZone.addEventListener(
    'touchstart',
    (e) => {
      e.preventDefault();
      if (lookId !== null) return;
      window.__touchDebug.look++;
      const t = e.changedTouches[0];
      lookId = t.identifier;
      lookLast = { x: t.clientX, y: t.clientY };
    },
    { passive: false }
  );
  lookZone.addEventListener(
    'touchmove',
    (e) => {
      const t = [...e.changedTouches].find((x) => x.identifier === lookId);
      if (!t) return;
      e.preventDefault();
      window.__touchDebug.lookMoves++;
      const dx = t.clientX - lookLast.x;
      const dy = t.clientY - lookLast.y;
      window.__touchDebug.lookDX += dx;
      window.__touchDebug.lookDY += dy;
      lookLast = { x: t.clientX, y: t.clientY };
      onLook(dx, dy);
    },
    { passive: false }
  );
  const lookEnd = (e) => {
    if ([...e.changedTouches].some((x) => x.identifier === lookId)) lookId = null;
  };
  lookZone.addEventListener('touchend', lookEnd);
  lookZone.addEventListener('touchcancel', lookEnd);

  // 按住型按钮：支持滑动跟手（手指滑出按钮后仍保持按下，
  // 这是手机 FPS 的必备行为——否则射击时手指一抖就断火）。
  const hold = (el, onStart, onEnd, key, aim = false) => {
    let last;
    let drag;
    let touchId = null;
    let down = false;
    const press = () => {
      if (down) return;
      down = true;
      el.classList.add('pressed');
      buzz(12);
      onStart();
    };
    const release = () => {
      if (!down) return;
      down = false;
      el.classList.remove('pressed');
      onEnd();
    };
    el.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (touchId !== null) return;
        window.__touchDebug[key]++;
        const finger = e.changedTouches[0];
        touchId = finger.identifier;
        last = finger;
        drag = aim && (key !== 'fire' || settings.fireLook !== false);
        press();
      },
      { passive: false }
    );
    el.addEventListener(
      'touchmove',
      (e) => {
        const t = [...e.changedTouches].find((x) => x.identifier === touchId);
        if (!t) return;
        e.preventDefault();
        e.stopPropagation();
        if (drag) {
          if (lookId === null) onLook(t.clientX - last.clientX, t.clientY - last.clientY);
          last = t;
          return;
        }
        const r = el.getBoundingClientRect();
        const inside =
          t.clientX >= r.left - TOUCH_PAD &&
          t.clientX <= r.right + TOUCH_PAD &&
          t.clientY >= r.top - TOUCH_PAD &&
          t.clientY <= r.bottom + TOUCH_PAD;
        if (inside) press();
        else release();
      },
      { passive: false }
    );
    const end = (e) => {
      if (touchId !== null && ![...e.changedTouches].some((x) => x.identifier === touchId)) return;
      touchId = null;
      release();
    };
    el.addEventListener(
      'touchend',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        end(e);
      },
      { passive: false }
    );
    el.addEventListener('touchcancel', () => {
      touchId = null;
      release();
    });
    return { release, el };
  };
  // 轻点型按钮：边沿触发（按下一次 = 动作一次）。
  //
  // 不能复用 hold() —— hold 的 press() 会在 touchmove 滑回按钮内时再次调用 onStart，
  // 而 tap 的业务语义是边沿触发。手机上手指出微汗后几乎不可能完全静止，
  // 一次触摸里"滑出→滑回"会被算成多次点击：
  //   jump/reload/skill  → 重复动作（不易察觉）
  //   ads/crouch         → input.ads = !input.ads 来回翻转，表现为"按了没反应"
  //   切枪               → 连切多把，最后一秒又切回原样，表现为"切不了枪"
  // 故此处独立实现：同一手势只认一次，不挂 touchmove。
  const tap = (el, fn, key) => {
    let fired = false;
    el.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (fired) return; // 同一手势内重复 touchstart 不重复触发
        fired = true;
        el.classList.add('pressed');
        buzz(12);
        window.__touchDebug[key]++;
        fn();
      },
      { passive: false }
    );
    const reset = () => {
      fired = false; // 抬手/取消后才允许下一次触发
      el.classList.remove('pressed');
    };
    el.addEventListener(
      'touchend',
      (e) => {
        e.stopPropagation();
        reset();
      },
      { passive: false }
    );
    el.addEventListener('touchcancel', reset);
  };

  hold(
    fireBtn,
    () => {
      input.fire = true;
    },
    () => {
      input.fire = false;
    },
    'fire',
    true
  );
  useBtn.addEventListener('touchcancel', () => { input.useQueued = false; });
  hold(
    useBtn,
    () => {
      input.useHeld = true;
      input.useQueued = true;
    },
    () => {
      input.useHeld = false;
    },
    'use'
  );
  tap(
    jumpBtn,
    () => {
      input.jumpQueued = true;
    },
    'jump'
  );
  hold(
    adsBtn,
    () => {
      ui.setAds(settings.touchAds === 'hold' || !input.ads);
    },
    () => {
      if (settings.touchAds === 'hold') ui.setAds(false);
    },
    'ads',
    true
  );
  tap(
    crouchBtn,
    () => {
      input.crouchHeld = !input.crouchHeld;
      crouchBtn.classList.toggle('active', input.crouchHeld);
    },
    'crouch'
  );
  tap(
    reloadBtn,
    () => {
      input.reloadQueued = true;
    },
    'reload'
  );
  tap(
    switchBtn,
    () => {
      input.swdQueued = 1;
      if (opts.onSwitchRequest) opts.onSwitchRequest(null, 1);
    },
    'switch'
  );
  tap(
    grenadeBtn,
    () => {
      if (opts.onGrenade) opts.onGrenade();
    },
    'grenade'
  );
  tap(
    shopBtn,
    () => {
      if (opts.onShop) opts.onShop();
    },
    'shop'
  );
  tap(
    scoreBtn,
    () => {
      input.scoreboard = !input.scoreboard;
    },
    'score'
  );
  tap(
    chatBtn,
    () => {
      if (opts.onChat) opts.onChat();
    },
    'chat'
  );
  tap(
    skillBtn,
    () => {
      input.skillQueued = true;
    },
    'skill'
  );
  tap(
    fullscreenBtn,
    () => {
      toggleFullscreen();
    },
    'fullscreen'
  );

  // 全屏：iOS Safari 需要用户手势，故必须由按钮触发（自动请求会静默失败）
  function toggleFullscreen() {
    const d = document;
    if (d.fullscreenElement || d.webkitFullscreenElement) {
      (d.exitFullscreen || d.webkitExitFullscreen)?.call(d);
    } else {
      const el = d.documentElement;
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req) {
        const p = req.call(el);
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    }
  }

  // 横屏建议：仅竖屏时显示，可手动关闭，不阻塞游玩
  let rotateDismissed = false;
  let portraitBefore;
  function updateRotateHint() {
    const portrait = window.matchMedia && window.matchMedia('(orientation: portrait)').matches;
    if (portraitBefore !== undefined && portraitBefore !== portrait) ui.reset();
    portraitBefore = portrait;
    if (rotateDismissed) return;
    rotateHint.classList.toggle('hidden', !portrait);
  }
  $btn('rotate-hint-close')?.addEventListener(
    'touchstart',
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      rotateDismissed = true;
      rotateHint.classList.add('hidden');
    },
    { passive: false }
  );
  window.addEventListener('orientationchange', updateRotateHint);
  window.addEventListener('resize', updateRotateHint);
  updateRotateHint();

  window.__touchDebug.ready = true;

  // 供 main.js 控制：技能按钮只在生化模式且自身为丧尸时出现
  // （与 js/hud.js 的 F 加速指示保持同一判定标准）
  ui.setSkillVisible = (visible) => {
    skillBtn.classList.toggle('hidden', !visible);
  };
  ui.setSprint = setSprint;
  ui.setAds = (on) => {
    input.ads = on;
    adsBtn.classList.toggle('active', on);
  };
  ui.setCrouch = (on) => {
    input.crouchHeld = on;
    crouchBtn.classList.toggle('active', on);
  };
  // 丧尸形态只有尸爪，切枪无意义（localCycleWeapon 对丧尸直接 return）。
  // 置灰并屏蔽触摸，避免玩家反复点击却毫无反馈。
  ui.setSwitchEnabled = (on) => {
    switchBtn.classList.toggle('disabled', !on);
    switchBtn.style.pointerEvents = on ? '' : 'none';
  };
  // 丧尸没有手雷：置灰避免反复点空
  ui.setGrenadeEnabled = (on) => {
    grenadeBtn.classList.toggle('disabled', !on);
    grenadeBtn.style.pointerEvents = on ? '' : 'none';
  };
  const resetTouch = () => {
    input.reset();
    joyId = lookId = null;
    idleJoy();
    for (const btn of ui.querySelectorAll('.touch-btn')) btn.dispatchEvent(new Event('touchcancel'));
    ui.setAds(false);
    ui.setCrouch(false);
  };
  ui.reset = resetTouch;
  window.addEventListener('blur', resetTouch);
  ui.dispose = () => {
    window.removeEventListener('orientationchange', updateRotateHint);
    window.removeEventListener('resize', updateRotateHint);
    window.removeEventListener('blur', resetTouch);
    document.body.classList.remove('touch-playing');
    ui.remove();
  };
  return ui;
}
