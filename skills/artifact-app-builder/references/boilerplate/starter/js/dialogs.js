// dialogs.js — one modal at a time, focus trap, focus return. Copy it unchanged.
//
// CRITICAL quirks:
// 1. alert(), confirm() and prompt() do nothing inside an artifact. confirmDlg() is the replacement:
//    `if (await confirmDlg({ title, text, yes })) …`.
// 2. The safe button ("Keep it") gets focus first, so Enter on a destructive dialog does nothing harmful.
// 3. Focus returns to whatever opened the dialog, unless that element is gone.
// 4. Needs these ids in index.html: dlg-scrim, dlg-confirm, confirm-h, confirm-text, confirm-yes, confirm-no.
import { $ } from "./state.js";

let openId = null;
let opener = null;
let onCloseFn = null;
let confirmResolve = null;

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

export function dlgOpen() { return openId; }

export function openDlg(id, focusEl, onClose) {
  if (openId) closeDlg();
  const dlg = $(id);
  if (!dlg) return;
  opener = document.activeElement;
  openId = id;
  onCloseFn = onClose || null;
  $("dlg-scrim").hidden = false;
  dlg.hidden = false;
  const target = focusEl || dlg.querySelector(FOCUSABLE);
  if (target) { try { target.focus(); } catch (e) {} }   // synchronous: the dialog is already unhidden, and a frame-late focus loses a fast Enter
}

export function closeDlg(returnFocus = true) {
  if (!openId) return;
  const dlg = $(openId);
  if (dlg) dlg.hidden = true;
  $("dlg-scrim").hidden = true;
  openId = null;
  const fn = onCloseFn; onCloseFn = null;
  const back = opener; opener = null;
  if (fn) { try { fn(); } catch (e) {} }
  if (returnFocus && back && back.isConnected && typeof back.focus === "function") {
    try { back.focus(); } catch (e) {}
  }
}

export function confirmDlg({ title, text, yes }) {
  if (confirmResolve) { const r = confirmResolve; confirmResolve = null; r(false); }
  $("confirm-h").textContent = title || "Are you sure?";
  $("confirm-text").textContent = text || "";
  $("confirm-yes").textContent = yes || "Delete";
  return new Promise(resolve => {
    confirmResolve = resolve;
    openDlg("dlg-confirm", $("confirm-no"), () => {
      if (confirmResolve) { const r = confirmResolve; confirmResolve = null; r(false); }
    });
  });
}

export function initDialogs() {
  $("dlg-scrim").addEventListener("click", () => closeDlg());
  $("confirm-no").addEventListener("click", () => closeDlg());
  $("confirm-yes").addEventListener("click", () => {
    const r = confirmResolve; confirmResolve = null;
    closeDlg(false);
    if (r) r(true);
  });
  document.addEventListener("keydown", e => {
    if (!openId || e.key !== "Tab") return;
    const dlg = $(openId);
    const items = Array.from(dlg.querySelectorAll(FOCUSABLE)).filter(n => !n.hidden && n.offsetParent !== null);
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1];
    const a = document.activeElement;
    if (!dlg.contains(a)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  });
}
