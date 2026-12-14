'use strict';

// Win+D（桌面窥视）不给窗口发 Electron 能收到的事件，窗口状态仍是「可见」，
// 所以只能问 Win32：前台是桌面，并且贴纸中心点当前落在桌面层上（被桌面盖住）。
// 满足时把贴纸抬到桌面上方；它仍是普通窗口，所以不会压住其他应用。

const koffi = require('koffi');
const user32 = koffi.load('user32.dll');

const POINT = koffi.struct('POINT', { x: 'int', y: 'int' });

const GetForegroundWindow = user32.func('void* GetForegroundWindow()');
const GetClassNameW = user32.func('int GetClassNameW(void* hwnd, _Out_ char16_t* buf, int max)');
const GetWindowRect = user32.func('int GetWindowRect(void* hwnd, _Out_ int* rect)');
const WindowFromPoint = user32.func('void* WindowFromPoint(POINT pt)');
const GetAncestor = user32.func('void* GetAncestor(void* hwnd, uint32 flags)');

const GA_ROOT = 2;

function classNameOf(hwnd) {
  const buf = new Uint16Array(256);
  const n = GetClassNameW(hwnd, buf, 256);
  return n > 0 ? Buffer.from(buf.buffer, 0, n * 2).toString('utf16le') : '';
}

function hwndOf(win) {
  return Number(win.getNativeWindowHandle().readBigInt64LE(0));
}

function foregroundIsDesktop() {
  const fg = GetForegroundWindow();
  if (!fg) return false;
  const cls = classNameOf(fg);
  return cls === 'Progman' || cls === 'WorkerW';
}

// 贴纸中心点当前的命中窗口是否属于桌面层（Progman / WorkerW 及其子窗口）
function isCoveredByDesktop(win) {
  const rect = new Int32Array(4);
  GetWindowRect(hwndOf(win), rect);
  const cx = Math.round((rect[0] + rect[2]) / 2);
  const cy = Math.round((rect[1] + rect[3]) / 2);
  const hit = WindowFromPoint({ x: cx, y: cy });
  if (!hit) return false;
  const root = GetAncestor(hit, GA_ROOT) || hit;
  const cls = classNameOf(root);
  return cls === 'Progman' || cls === 'WorkerW';
}

function isDesktopPeekActive(win) {
  return foregroundIsDesktop() && isCoveredByDesktop(win);
}

module.exports = { isDesktopPeekActive };
