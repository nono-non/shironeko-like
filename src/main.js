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
const CAM_HEIGHT = 18;  // 14 → 18（高さを上げる）
const CAM_BACK = 7;     // 10 → 7（手前に引く距離を減らす）
const CAM_SHIFT_X = 0;   // 見る中心を右へずらす量（マイナスで左）
const CAM_SHIFT_Z = -1;  // 見る中心を奥（画面の上）へずらす量（プラスで手前）
const STICK_MAX = 60;  // 丸い枠の半径（px）。つまみが動ける範囲
const STICK_DEAD = 8;  // これ以下の引っ張りは無視する（誤作動防止）
const ROT_DIR = 1;  // 回る向きが逆に感じたら -1 にする
const ZOOM_MIN = 0.6;  // いちばん近づいた時の倍率（小さいほど拡大）
const ZOOM_MAX = 3.0;  // いちばん引いた時の倍率（大きいほど広く見える）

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

function createEnemy(col, row) {
  const enemy = new THREE.Group();

  const enemyBody = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 1.6, 1.2),
    new THREE.MeshLambertMaterial({ color: 0xcc3344 })
  );
  enemyBody.position.y = 0.8;
  enemy.add(enemyBody);

  // 向いている方向が分かるように、前に黄色い目印を付ける
  const mark = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.3, 0.2),
    new THREE.MeshLambertMaterial({ color: 0xffee66 })
  );
  mark.position.set(0, 1.2, 0.65);
  enemy.add(mark);

  enemy.position.set(col * TILE, FLOOR_TOP, row * TILE);
  scene.add(enemy);
  enemies.push(enemy);
}

stage.enemies.forEach((e) => createEnemy(e.col, e.row));

// ===== カメラ =====
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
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
let camZoom = 1;   // 今のズーム倍率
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
    rotating = true;
    lastAngle = twoPointerAngle();
    lastDist = twoPointerDist();
    return;
  }
  if (pointers.size > 2 || rotating || needRelease) return;

  // 1本指: ぷにコン開始
  activePointer = event.pointerId;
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

// ===== メインループ =====
const clock = new THREE.Clock();

function updatePlayer(dt) {
  if (moveInput.x === 0 && moveInput.z === 0) return;

  // 画面基準の方向を、カメラの向きに合わせて世界の方向に直す
  const s = Math.sin(camYaw);
  const c = Math.cos(camYaw);
  const wx = c * moveInput.x + s * moveInput.z;
  const wz = -s * moveInput.x + c * moveInput.z;

  player.rotation.y = Math.atan2(wx, wz);
  const step = MOVE_SPEED * dt;
  tryMove(player, wx * step, wz * step, PLAYER_RADIUS);
}

function updateEnemies(dt) {
  for (const enemy of enemies) {
    const dx = player.position.x - enemy.position.x;
    const dz = player.position.z - enemy.position.z;
    const dist = Math.hypot(dx, dz);

    enemy.rotation.y = Math.atan2(dx, dz); // いつもプレイヤーの方を向く

    if (dist > ENEMY_STOP_DIST) {
      const step = ENEMY_SPEED * dt;
      tryMove(enemy, (dx / dist) * step, (dz / dist) * step, ENEMY_RADIUS);
    }
  }
}

function updateCamera(dt) {
  camTarget.lerp(player.position, 1 - Math.exp(-5 * dt));

  const s = Math.sin(camYaw);
  const c = Math.cos(camYaw);

  // 見る中心のずらし（右上）も、回転に合わせて回す
  const shiftRight = CAM_SHIFT_X;
  const shiftUp = -CAM_SHIFT_Z;
  const lx = camTarget.x + c * shiftRight - s * shiftUp;
  const lz = camTarget.z - s * shiftRight - c * shiftUp;

  // カメラは見る点の周りを回る
    camera.position.set(
    lx + s * CAM_BACK * camZoom,
    CAM_HEIGHT * camZoom,
    lz + c * CAM_BACK * camZoom
  );
  camera.lookAt(lx, camTarget.y, lz);
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  updatePlayer(dt);
  updateEnemies(dt);
  updateCamera(dt);
  renderer.render(scene, camera);
}
animate();