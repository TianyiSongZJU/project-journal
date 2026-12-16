import {desktopIcon} from './desktop-icons.js';
import {uiPreferences, noteHeightRange} from './ui-preferences.js';

const defaults = new Map([
 ['project-note', 260],
 ['inspector-project-note', 240],
 ['inspector-note', 220],
 ['weekly-note', 240],
 ['record-note', 180]
]);

export function mountNoteHeight(input, wrap) {
 const defaultHeight = defaults.get(input.id);
 if (!defaultHeight) return;

 const grip = document.createElement('div');
 grip.className = 'note-height-grip';
 grip.innerHTML = desktopIcon('resize');
 grip.tabIndex = 0;
 grip.setAttribute('role', 'separator');
 grip.setAttribute('aria-orientation', 'horizontal');
 grip.setAttribute('aria-label', '调整笔记编辑区高度');
 grip.title = '拖动调整高度，也可使用上下方向键';
 grip.setAttribute('aria-valuemin', noteHeightRange.min);
 grip.setAttribute('aria-valuemax', noteHeightRange.max);
 wrap.append(grip);
 wrap.classList.add('has-note-height');

 let key, height, drag;
 const pane = input.closest('.month-inspector');
 let layout;
 function display(value) {
  height = Math.max(noteHeightRange.min, Math.min(noteHeightRange.max, Math.round(value)));
  wrap.style.setProperty('--note-height', height + 'px');
  grip.setAttribute('aria-valuenow', height);
 }
 input._markdownRestoreHeight = () => {
  const next = input.dataset.noteHeightKey || input.id;
  if (key !== next) {
   if (drag && grip.hasPointerCapture(drag.pointerId)) grip.releasePointerCapture(drag.pointerId);
   drag = null;
   key = next;
  }
  if (pane) {
   if (!height) display(defaultHeight);
   scheduleFit();
   return;
  }
  const saved = uiPreferences.noteHeight(key) ?? defaultHeight;
  if (!drag && saved !== height) display(saved);
 };
 // Measure the visible editor after the inspector has moved into its view.
 // Subtract everything except the editor, including the card's bottom padding.
 let frame;
 function scheduleFit() {
  if (!frame) frame = requestAnimationFrame(fit);
 }
 function fit() {
  frame = null;
  if (drag || !wrap.offsetHeight) return;
  const main = pane.closest('main'), host = pane.parentElement;
  const timeView = host.matches('.tr-inspector-host');
  const stacked = innerWidth <= (timeView ? 1080 : 760);
  const bounds = main.getBoundingClientRect();
  const bottom = Math.min(innerHeight, bounds.bottom) - parseFloat(getComputedStyle(main).paddingBottom);
  let limit;
  if (timeView) {
   limit = parseFloat(getComputedStyle(pane).maxHeight);
  } else if (!stacked && !pane.closest('.month-view')) {
   // As the heatmap scrolls away, use the newly visible space. Only the
   // left column may extend the scroll range, never the growing editor.
   const top = host.getBoundingClientRect().top;
   const header = main.querySelector('.workspace-header');
   const inset = header && getComputedStyle(header).position === 'sticky' ? header.offsetHeight + 15 : 0;
   const stickyTop = bounds.top + parseFloat(getComputedStyle(main).paddingTop) + inset;
   pane.style.setProperty('--year-pane-top', inset + 'px');
   const initial = bottom - top - main.scrollTop;
   const leftHeight = host.querySelector('.review-analytics').offsetHeight;
   limit = Math.min(bottom - Math.max(top, stickyTop), Math.max(initial, leftHeight));
   pane.style.setProperty('--year-pane-limit', Math.floor(bottom - stickyTop) + 'px');
  } else {
   limit = bottom - pane.getBoundingClientRect().top - main.scrollTop;
  }
  const otherHeight = pane.scrollHeight - wrap.offsetHeight;
  const available = stacked || !Number.isFinite(limit) ? defaultHeight : Math.floor(limit - otherHeight);
  const next = [input._markdownContext, host.id, host.className, available].join('|');
  if (layout === next) return;
  layout = next;
  const preferred = uiPreferences.noteHeight(key);
  // Retain small manual adjustments within one line of the new fit.
  const fits = preferred != null && Math.abs(preferred - available) <= 20;
  const value = stacked || fits ? preferred ?? defaultHeight : available;
  if (value !== height) display(value);
 }
 if (pane) {
  const observer = new ResizeObserver(scheduleFit);
  for (const node of [pane,pane.closest('main'),pane.querySelector('#inspector-content, .weekly-page'),document.querySelector('.calendar-surface'),document.querySelector('.review-analytics')]) {
   if (node) observer.observe(node);
  }
  pane.closest('main').addEventListener('scroll', () => {
   if (pane.parentElement.id === 'review-bottom' && !pane.closest('.month-view')) scheduleFit();
  }, {passive:true});
  window.addEventListener('resize', scheduleFit);
 }
 input._markdownRestoreHeight();

 grip.addEventListener('pointerdown', event => {
  if (event.button !== 0 || !event.isPrimary) return;
  event.preventDefault();
  drag = {pointerId:event.pointerId, y:event.clientY, height};
  grip.setPointerCapture(event.pointerId);
 });
 grip.addEventListener('pointermove', event => {
  if (drag?.pointerId === event.pointerId) display(drag.height + event.clientY - drag.y);
 });
 grip.addEventListener('pointerup', event => {
  if (drag?.pointerId !== event.pointerId) return;
  drag = null;
  uiPreferences.setNoteHeight(key, height);
 });
 grip.addEventListener('lostpointercapture', () => {
  if (!drag) return;
  display(drag.height);
  drag = null;
 });
 grip.addEventListener('keydown', event => {
  const step = event.shiftKey ? 50 : 10;
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const next = {ArrowUp:height-step, ArrowDown:height+step, Home:noteHeightRange.min, End:noteHeightRange.max}[event.key];
  display(next);
  uiPreferences.setNoteHeight(key, height);
 });
}
