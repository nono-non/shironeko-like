import * as THREE from 'three';
import { bossStage } from './stages/boss.js';

// ===== 今回遊ぶ面（面を変えるときはここを差し替える）=====
const stage = bossStage;
const MAP = stage.map;

// ===== 設定（数字はここで変えられます）=====
const TILE = 2;             // タイル1枚の大きさ
const FLOOR_TOP = 0.2;      // 床の表面の高さ
const MOVE_SPEED = 6;       // プレイヤーの歩く速さ
const PLAYER_RADIUS = 0.4;  // プレイヤーの体の太さ
const ENEMY_SPEED = 3;      // 敵の歩く速さ
const ENEMY_RADIUS = 0.6;   // 敵の体の太さ
const ENEMY_STOP_DIST = 1.6; // 敵がプレイヤーにこれ以上近づかない距離

// カメラの設定をここにまとめる
// offset: キャラからカメラまでの位置 / lookAtOffset: キャラからどこを見るか
// fov: 画角（小さいほど望遠） / followSpeed: キャラへの追従の速さ
const CAMERA_PRESET = {
  offset: { x: 0, y: 9.5, z: 9.5 },
  lookAtOffset: { x: 0, y: 1.0, z: -2.5 },
  fov: 40,
  followSpeed: 8,
};

const STICK_MAX = 60;  // 丸い枠の半径（px）。つまみが動ける範囲
const STICK_DEAD = 8;  // これ以下の引っ張りは無視する（誤作動防止）
const ROT_DIR = 1;  // 回る向きが逆に感じたら -1 にする
const ZOOM_MIN = 2.0;  // いちばん近づいた時の倍率（小さいほど拡大）
const ZOOM_MAX = 4.0;  // いちばん引いた時の倍率（大きいほど広く見える）

const ATTACK_RANGE = 3;      // 剣が届く距離
const ATTACK_ANGLE = 120;    // 攻撃範囲の角度（キャラの正面を中心に、度）
const LUNGE_MAX = 0.4;     // 踏み込む最大距離
const LUNGE_MIN_GAP = 1.2;  // 敵との距離がこれ以下なら踏み込まない（近すぎる時）
const LUNGE_TURN_LIMIT = 70; // 向きの差がこの角度（度）以内になってから踏み込む
const LUNGE_TIME = 0.1;     // 踏み込みにかける秒数
const ASSIST_RANGE = 10;        // 自動補正で敵を探す距離（全方向360°）
const ASSIST_TURN_PENALTY = 2; // 向きのずれによる「遠く扱い」の最大量（大きいほど正面を優先）
const ATTACK_TURN_SPEED = 600; // 攻撃中の旋回速度（度/秒）。大きいほど素早く振り向く
const HIT_DELAY = 0.12;        // タップからダメージが入るまでの秒数（この間に旋回する）
const DEBUG_TARGET = true;     // true の間、選ばれた敵を黄色くする（確認用）
const TAP_MAX_TIME = 250;    // この時間（ミリ秒）以内に離したらタップ
const TAP_MAX_MOVE = 12;     // これ以上指が動いたらタップではなく移動（px）
const ATTACK_COOLDOWN = 0.4;  // 次に攻撃できるまでの秒数
const ATTACK_DAMAGE = 25;     // 基本ダメージ（実際は +0〜9 のばらつきが付く）

const mapH = MAP.length;
const mapW = MAP[0].length;

// ===== シーン・描画の準備 =====
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0612);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.domElement.style.touchAction = 'none';
document.body.style.margin = '0';
document.body.style.overflow = 'hidden';
document.body.appendChild(renderer.domElement);

scene.add(new THREE.AmbientLight(0xffffff, 0.7));
const sun = new THREE.DirectionalLight(0xffffff, 0.8);
sun.position.set(5, 10, 5);
scene.add(sun);

// ===== マップの判定 =====
function isFloorAt(x, z) {
  const col = Math.round(x / TILE);
  const row = Math.round(z / TILE);
  if (col < 0 || col >= mapW || row < 0 || row >= mapH) return false;
  return MAP[row][col] === 1;
}

// 体の四隅がすべて床の上なら、そこに立てる（radius = 体の太さ）
function canStand(x, z, radius) {
  return (
    isFloorAt(x - radius, z - radius) &&
    isFloorAt(x + radius, z - radius) &&
    isFloorAt(x - radius, z + radius) &&
    isFloorAt(x + radius, z + radius)
  );
}

// 壁にぶつかったら、壁に沿ってずれながら動かす（プレイヤーも敵も共通）
function tryMove(obj, mx, mz, radius) {
  const nx = obj.position.x + mx;
  const nz = obj.position.z + mz;
  if (canStand(nx, nz, radius)) {
    obj.position.x = nx;
    obj.position.z = nz;
    return true;
  }
  if (canStand(nx, obj.position.z, radius)) {
    obj.position.x = nx;
    return true;
  }
  if (canStand(obj.position.x, nz, radius)) {
    obj.position.z = nz;
    return true;
  }
  return false;
}

// ===== 床と壁を作る =====
const tileGeo = new THREE.BoxGeometry(TILE, 0.4, TILE);
const wallGeo = new THREE.BoxGeometry(TILE, 1.2, TILE);
const wallMat = new THREE.MeshLambertMaterial({ color: 0x2a1a44 });

function hasFloorNeighbor(row, col) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  return dirs.some(([dr, dc]) => {
    const r = row + dr;
    const c = col + dc;
    return r >= 0 && r < mapH && c >= 0 && c < mapW && MAP[r][c] === 1;
  });
}

for (let row = 0; row < mapH; row++) {
  for (let col = 0; col < mapW; col++) {
    if (MAP[row][col] === 1) {
      const color = new THREE.Color(0x6a3fa0);
      color.offsetHSL(0, 0, (Math.random() - 0.5) * 0.08);
      const tile = new THREE.Mesh(tileGeo, new THREE.MeshLambertMaterial({ color }));
      tile.position.set(col * TILE, 0, row * TILE);
      scene.add(tile);
    } else if (hasFloorNeighbor(row, col)) {
      const wall = new THREE.Mesh(wallGeo, wallMat);
      wall.position.set(col * TILE, 0.4, row * TILE);
      scene.add(wall);
    }
  }
}

// ===== プレイヤー（仮の人型）=====
const player = new THREE.Group();

const body = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.4, 0.8, 4, 8),
  new THREE.MeshLambertMaterial({ color: 0xffd27a })
);
body.position.y = 0.9;
player.add(body);

const head = new THREE.Mesh(
  new THREE.SphereGeometry(0.35, 12, 12),
  new THREE.MeshLambertMaterial({ color: 0xffe9c4 })
);
head.position.y = 1.75;
player.add(head);

const nose = new THREE.Mesh(
  new THREE.BoxGeometry(0.15, 0.15, 0.3),
  new THREE.MeshLambertMaterial({ color: 0xcc4444 })
);
nose.position.set(0, 1.75, 0.4);
player.add(nose);

player.position.set(stage.start.col * TILE, FLOOR_TOP, stage.start.row * TILE);
scene.add(player);

// ===== 敵（仮の赤い箱）=====
const enemies = [];

function createEnemy(col, row, maxHp) {
  const enemy = new THREE.Group();

  const bodyMat = new THREE.MeshLambertMaterial({ color: 0xcc3344 });
  const enemyBody = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.6, 1.2), bodyMat);
  enemyBody.position.y = 0.8;
  enemy.add(enemyBody);

  const mark = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.3, 0.2),
    new THREE.MeshLambertMaterial({ color: 0xffee66 })
  );
  mark.position.set(0, 1.2, 0.65);
  enemy.add(mark);

  // HPバー（敵が回転しても傾かないよう、敵の子ではなく別に置く）
  const bar = new THREE.Group();
  const backGeo = new THREE.PlaneGeometry(1.6, 0.2);
  const fillGeo = new THREE.PlaneGeometry(1.6, 0.2);
  fillGeo.translate(0.8, 0, 0); // 左端を基準に縮むようにする
  const barBack = new THREE.Mesh(
    backGeo,
    new THREE.MeshBasicMaterial({ color: 0x220000, depthTest: false })
  );
  const barFill = new THREE.Mesh(
    fillGeo,
    new THREE.MeshBasicMaterial({ color: 0x44ff55, depthTest: false })
  );
  barFill.position.x = -0.8;
  barBack.renderOrder = 10; // 他の物より手前に描く
  barFill.renderOrder = 11;
  bar.add(barBack);
  bar.add(barFill);
  scene.add(bar);

  enemy.userData = { hp: maxHp, maxHp, bodyMat, bar, barFill, flash: 0 };

  enemy.position.set(col * TILE, FLOOR_TOP, row * TILE);
  scene.add(enemy);
  enemies.push(enemy);
}

stage.enemies.forEach((e) => createEnemy(e.col, e.row, e.hp));

// ===== カメラ =====
// fov（画角）を CAMERA_PRESET から読む
const camera = new THREE.PerspectiveCamera(CAMERA_PRESET.fov, 1, 0.1, 200);
const camTarget = player.position.clone();

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();
// ===== 操作（1本指: ぷにコン / 2本指: ひねって回転）=====
const moveInput = { x: 0, z: 0 }; // 画面基準の方向（右 = +x、下 = +z）
let activePointer = null;
let originX = 0;
let originY = 0;

const pointers = new Map(); // 今触れている指（番号 → 位置）
let rotating = false;       // 2本指で回転中か
let needRelease = false;    // 回転後、残った指は一度離すまで無視する
let lastAngle = 0;
let camYaw = 0;             // カメラの回転角（ラジアン）
let tapStart = null; // タップ判定用（触り始めの記録）
let camZoom = 3;   // 今のズーム倍率
let lastDist = 0;  // 前回の2本指の間隔


function makeCircle(size, border, bg) {
  const el = document.createElement('div');
  Object.assign(el.style, {
    position: 'fixed',
    width: size + 'px',
    height: size + 'px',
    borderRadius: '50%',
    border: border,
    background: bg,
    transform: 'translate(-50%, -50%)',
    pointerEvents: 'none',
    display: 'none',
  });
  document.body.appendChild(el);
  return el;
}
const ring = makeCircle(STICK_MAX * 2, '2px solid rgba(255,255,255,0.5)', 'rgba(255,255,255,0.1)');
const knob = makeCircle(50, '2px solid rgba(255,255,255,0.8)', 'rgba(255,255,255,0.4)');

function moveElement(el, x, y) {
  el.style.left = x + 'px';
  el.style.top = y + 'px';
}

function stopStick() {
  activePointer = null;
  moveInput.x = 0;
  moveInput.z = 0;
  ring.style.display = 'none';
  knob.style.display = 'none';
}

// 2本の指を結ぶ線の角度
function twoPointerAngle() {
  const [a, b] = [...pointers.values()];
  return Math.atan2(b.y - a.y, b.x - a.x);
}
// 2本の指の間隔
function twoPointerDist() {
  const [a, b] = [...pointers.values()];
  return Math.hypot(b.x - a.x, b.y - a.y);
}

const canvas = renderer.domElement;

canvas.addEventListener('pointerdown', (event) => {
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  canvas.setPointerCapture(event.pointerId);

  if (pointers.size === 2) {
    // 2本目の指が触れたら、歩く操作をやめて回転モードにする
    stopStick();
    tapStart = null;
    rotating = true;
    lastAngle = twoPointerAngle();
    lastDist = twoPointerDist();
    return;
  }
  if (pointers.size > 2 || rotating || needRelease) return;

  // 1本指: ぷにコン開始
  activePointer = event.pointerId;
  tapStart = { id: event.pointerId, time: performance.now(), moved: false };
  originX = event.clientX;
  originY = event.clientY;
  moveElement(ring, originX, originY);
  moveElement(knob, originX, originY);
  ring.style.display = 'block';
  knob.style.display = 'block';
});

canvas.addEventListener('pointermove', (event) => {
  if (!pointers.has(event.pointerId)) return;
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    // 回転 + ズーム中
  if (rotating && pointers.size >= 2) {
    const angle = twoPointerAngle();
    let delta = angle - lastAngle;
    if (delta > Math.PI) delta -= Math.PI * 2;
    if (delta < -Math.PI) delta += Math.PI * 2;
    camYaw += delta * ROT_DIR;
    lastAngle = angle;

    // 指を広げると近づき、狭めると引く。上限・下限の範囲に収める
    const dist = twoPointerDist();
    if (lastDist > 0 && dist > 0) {
      camZoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, camZoom * (lastDist / dist)));
    }
    lastDist = dist;
    return;
  }

  // ぷにコン
  if (event.pointerId !== activePointer) return;
  const dx = event.clientX - originX;
  const dy = event.clientY - originY;
  const len = Math.hypot(dx, dy);
  if (tapStart && len > TAP_MAX_MOVE) tapStart.moved = true;

  const shown = Math.min(len, STICK_MAX);
  const kx = len > 0 ? originX + (dx / len) * shown : originX;
  const ky = len > 0 ? originY + (dy / len) * shown : originY;
  moveElement(knob, kx, ky);

  if (len < STICK_DEAD) {
    moveInput.x = 0;
    moveInput.z = 0;
  } else {
    moveInput.x = dx / len;
    moveInput.z = dy / len;
  }
});

function onPointerEnd(event) {
  // 短く、動かさずに離したらタップ = 攻撃
if (tapStart && tapStart.id === event.pointerId) {
  const quick = performance.now() - tapStart.time <= TAP_MAX_TIME;
  if (quick && !tapStart.moved && !rotating && event.type === 'pointerup') attack();
  tapStart = null;
}
  pointers.delete(event.pointerId);
  if (rotating && pointers.size < 2) {
    rotating = false;
    needRelease = pointers.size > 0; // 残った指は離すまでスティックにしない
  }
  if (event.pointerId === activePointer) stopStick();
  if (pointers.size === 0) needRelease = false;
}
canvas.addEventListener('pointerup', onPointerEnd);
canvas.addEventListener('pointercancel', onPointerEnd);
// PCで試す用: ホイールでズーム
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const factor = 1 + Math.sign(e.deltaY) * 0.1;
  camZoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, camZoom * factor));
}, { passive: false });

// PCで試す用: Q / E キーで回転
window.addEventListener('keydown', (e) => {
  if (e.key === 'q') camYaw -= 0.15;
  if (e.key === 'e') camYaw += 0.15;
});

// ===== 剣（振り下ろす時だけ見える）=====
const SWING_TIME = 0.22; // 振り下ろしにかかる秒数
const SWING_TILT = 0.8; // 振る面の傾き（ラジアン）。大きいほど斜め、0で縦振り
// ===== 剣（振り下ろす時だけ見える）=====
// swordTilt: 振る面を斜めに傾ける入れ物 / swordPivot: その中で振り下ろす軸
const swordTilt = new THREE.Group();
swordTilt.position.set(-0.5, 1.2, 0.2); // キャラの右手（キャラは +z を向くので右は -x）
swordTilt.rotation.z = SWING_TILT;      // 上が右、下が左になるよう傾ける
player.add(swordTilt);

const swordPivot = new THREE.Group();   // 剣の付け根（ここを回す）
const swordGeo = new THREE.BoxGeometry(0.12, 0.12, 1.8);
swordGeo.translate(0, 0, 1.0); // 付け根から前へ伸びるようにずらす
swordPivot.add(new THREE.Mesh(swordGeo, new THREE.MeshLambertMaterial({ color: 0xe8e8ff })));
swordPivot.visible = false;
swordTilt.add(swordPivot);

let attackTimer = 0; // 0 になるまで次の攻撃はできない
let swingTimer = 0;
let attackTarget = null; // 今回の攻撃で狙っている敵
let hitTimer = 0;        // 0 より大きい間は、ダメージ判定待ち
let lungeLeft = 0; // 残りの踏み込み距離

// ===== ダメージ数字 =====
const floatingTexts = [];
const tmpV = new THREE.Vector3();

function showDamage(worldPos, amount) {
  const el = document.createElement('div');
  el.textContent = amount;
  Object.assign(el.style, {
    position: 'fixed',
    color: '#fff',
    fontSize: '28px',
    fontWeight: 'bold',
    fontFamily: 'sans-serif',
    textShadow: '0 0 4px #000, 0 0 4px #000, 0 0 4px #000',
    transform: 'translate(-50%, -50%)',
    pointerEvents: 'none',
  });
  document.body.appendChild(el);
  floatingTexts.push({ el, pos: worldPos.clone(), age: 0 });
}

// 3D上の位置を画面上の位置に直して、上へ浮かせながら消す
function updateFloatingTexts(dt) {
  camera.updateMatrixWorld();
  for (let i = floatingTexts.length - 1; i >= 0; i--) {
    const t = floatingTexts[i];
    t.age += dt;
    if (t.age > 0.8) {
      t.el.remove();
      floatingTexts.splice(i, 1);
      continue;
    }
    tmpV.copy(t.pos);
    tmpV.y += t.age * 2;
    tmpV.project(camera);
    t.el.style.left = ((tmpV.x + 1) / 2) * window.innerWidth + 'px';
    t.el.style.top = ((1 - tmpV.y) / 2) * window.innerHeight + 'px';
    t.el.style.opacity = Math.min(1, (0.8 - t.age) / 0.4);
  }
}

// ===== ダメージ処理 =====
function removeEnemy(enemy) {
  scene.remove(enemy);
  scene.remove(enemy.userData.bar);
  const i = enemies.indexOf(enemy);
  if (i >= 0) enemies.splice(i, 1);
}

function damageEnemy(enemy, amount) {
  const d = enemy.userData;
  d.hp = Math.max(0, d.hp - amount);
  d.flash = 0.1; // 少しの間、白く光らせる
  d.barFill.scale.x = d.hp / d.maxHp;
  showDamage(tmpV.set(enemy.position.x, 2.2, enemy.position.z), amount);
  if (d.hp <= 0) removeEnemy(enemy);
}

// ===== 攻撃対象の探索 =====
// プレイヤーの周囲 ASSIST_RANGE 以内の敵から、狙う1体を選ぶ。なければ null
function findAssistTarget() {
  const fx = Math.sin(player.rotation.y); // いまの向き（長さ1）
  const fz = Math.cos(player.rotation.y);

  let best = null;
  let bestScore = Infinity;

  for (const e of enemies) {
    const dx = e.position.x - player.position.x;
    const dz = e.position.z - player.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > ASSIST_RANGE) continue; // 範囲外（全方向なので角度では除外しない）

    // 向きのずれ: 正面なら 0、真後ろなら 1
    const cos = dist > 0 ? (dx * fx + dz * fz) / dist : 1;
    const turn = (1 - cos) / 2;

    // 点数が小さいほど優先。基本は距離、向きのずれは少しだけ加点
    const score = dist * (1 + turn * ASSIST_TURN_PENALTY);

    if (score < bestScore) {
      best = e;
      bestScore = score;
    }
  }
  return best;
}

// ===== 攻撃の開始（ダメージはまだ入らない）=====
function attack() {
  if (attackTimer > 0) return;
  attackTimer = ATTACK_COOLDOWN;
  swingTimer = SWING_TIME;
  hitTimer = HIT_DELAY;

  attackTarget = findAssistTarget();
  if (DEBUG_TARGET && attackTarget) attackTarget.userData.flash = 0.4;

// 踏み込む距離を決める
  lungeLeft = 0;
  if (attackTarget) {
    // 敵がいる: 近づきすぎない分だけ
    const dist = Math.hypot(
      attackTarget.position.x - player.position.x,
      attackTarget.position.z - player.position.z
    );
    lungeLeft = Math.max(0, Math.min(LUNGE_MAX, dist - LUNGE_MIN_GAP));
  } else {
    // 敵がいない: 向いている方向へ、最大まで踏み込む
    lungeLeft = LUNGE_MAX;
  }
}

// ===== ダメージ判定（HIT_DELAY 秒後に呼ばれる。正面 ATTACK_ANGLE 度の扇形）=====
function applyHit() {
  const fx = Math.sin(player.rotation.y);
  const fz = Math.cos(player.rotation.y);
  const minCos = Math.cos(((ATTACK_ANGLE / 2) * Math.PI) / 180);

  for (const e of [...enemies]) {
    const dx = e.position.x - player.position.x;
    const dz = e.position.z - player.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > ATTACK_RANGE) continue;

    const cos = dist > 0 ? (dx * fx + dz * fz) / dist : 1;
    if (cos >= minCos) {
      damageEnemy(e, ATTACK_DAMAGE + Math.floor(Math.random() * 10));
    }
  }
}

// 攻撃中で、狙っている敵がまだ生きているか
function isAssistTurning() {
  return swingTimer > 0 && attackTarget !== null && enemies.includes(attackTarget);
}

// 踏み込み中か（敵を狙っていても、いなくても true）
function isLunging() {
  return lungeLeft > 0 && swingTimer > 0;
}

function updateCombat(dt) {
  if (attackTimer > 0) attackTimer -= dt;
  if (swingTimer > 0) swingTimer -= dt;

  // 攻撃中は、狙っている敵のほうへ少しずつ向きを回す
  if (isAssistTurning()) {
    const dx = attackTarget.position.x - player.position.x;
    const dz = attackTarget.position.z - player.position.z;
    const desired = Math.atan2(dx, dz); // 敵の方向

    // 今の向きとの差を -180°〜180° にして、近いほうの回り方を選ぶ
    let diff = desired - player.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));

    // 1フレームで回せる量には上限がある（これで瞬時に振り向かない）
    const maxTurn = ((ATTACK_TURN_SPEED * Math.PI) / 180) * dt;
    player.rotation.y += Math.max(-maxTurn, Math.min(maxTurn, diff));
  }

      // 踏み込み
  if (isLunging()) {
    let canGo = true;
    let maxStep = lungeLeft;

    if (isAssistTurning()) {
      // 敵がいる: ほぼ向いてから、近づきすぎない範囲で前へ出る
      const dx = attackTarget.position.x - player.position.x;
      const dz = attackTarget.position.z - player.position.z;
      const dist = Math.hypot(dx, dz);

      let diff = Math.atan2(dx, dz) - player.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));

      canGo = dist > LUNGE_MIN_GAP && Math.abs(diff) <= (LUNGE_TURN_LIMIT * Math.PI) / 180;
      maxStep = Math.min(maxStep, dist - LUNGE_MIN_GAP);
    }
    // 敵がいない場合は、向いている方向へそのまま進む

    if (canGo) {
      const step = Math.min(maxStep, (LUNGE_MAX / LUNGE_TIME) * dt);
      const moved = tryMove(
        player,
        Math.sin(player.rotation.y) * step,
        Math.cos(player.rotation.y) * step,
        PLAYER_RADIUS
      );
      lungeLeft = moved ? lungeLeft - step : 0; // 壁にぶつかったら終了
    }
  } else if (swingTimer <= 0) {
    lungeLeft = 0; // 攻撃が終わったら残りは捨てる
  }

  // 旋回しながら待って、時間が来たらダメージ判定
  if (hitTimer > 0) {
    hitTimer -= dt;
    if (hitTimer <= 0) applyHit();
  }

  // 剣の振り下ろし（前と同じ）
  const swinging = swingTimer > 0;
  swordPivot.visible = swinging;
  if (swinging) {
    const t = 1 - swingTimer / SWING_TIME;
    swordPivot.rotation.x = -2.2 + 2.6 * t * t;
  }
}

// ===== メインループ =====
const clock = new THREE.Clock();

function updatePlayer(dt) {
  if (moveInput.x === 0 && moveInput.z === 0) return;

  // 画面基準の方向を、カメラの向きに合わせて世界の方向に直す
  const s = Math.sin(camYaw);
  const c = Math.cos(camYaw);
  const wx = c * moveInput.x + s * moveInput.z;
  const wz = -s * moveInput.x + c * moveInput.z;

    if (!isAssistTurning()) player.rotation.y = Math.atan2(wx, wz); // 攻撃中の旋回を優先
  const step = MOVE_SPEED * dt;
  tryMove(player, wx * step, wz * step, PLAYER_RADIUS);
}

function updateEnemies(dt) {
  for (const enemy of enemies) {
    const dx = player.position.x - enemy.position.x;
    const dz = player.position.z - enemy.position.z;
    const dist = Math.hypot(dx, dz);

    enemy.rotation.y = Math.atan2(dx, dz);

    if (dist > ENEMY_STOP_DIST) {
      const step = ENEMY_SPEED * dt;
      tryMove(enemy, (dx / dist) * step, (dz / dist) * step, ENEMY_RADIUS);
    }

    // 攻撃を受けた直後は白く光らせる
    const d = enemy.userData;
    if (d.flash > 0) d.flash -= dt;
    d.bodyMat.emissive.setHex(d.flash > 0 ? 0x888888 : 0x000000);

    // HPバーを敵の頭上に置いて、いつも画面の正面に向ける
    d.bar.position.set(enemy.position.x, 2.4, enemy.position.z);
    d.bar.quaternion.copy(camera.quaternion);
  }
}

function updateCamera(dt) {
  // followSpeed が大きいほど、キャラに早く追いつく
  camTarget.lerp(player.position, 1 - Math.exp(-CAMERA_PRESET.followSpeed * dt));

  // camYaw だけ回した向きを作る（回転しても構図が崩れない）
  const s = Math.sin(camYaw);
  const c = Math.cos(camYaw);
  const o = CAMERA_PRESET.offset;
  const l = CAMERA_PRESET.lookAtOffset;

  // カメラ位置 = 追従点 + offset（回転と camZoom を反映）
  camera.position.set(
    camTarget.x + (c * o.x + s * o.z) * camZoom,
    camTarget.y + o.y * camZoom,
    camTarget.z + (-s * o.x + c * o.z) * camZoom
  );

  // 見る点 = 追従点 + lookAtOffset（回転だけ反映。ズームでは動かさない）
  camera.lookAt(
    camTarget.x + c * l.x + s * l.z,
    camTarget.y + l.y,
    camTarget.z - s * l.x + c * l.z
  );
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  updatePlayer(dt);
  updateEnemies(dt);
  updateCombat(dt);
  updateCamera(dt);
  updateFloatingTexts(dt); // カメラが動いた後に画面位置を計算する
  renderer.render(scene, camera);
}
animate();