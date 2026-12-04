import { buildTimeWheelHtml } from './picker-views.js';

function buildButtonsBlock() {
  return `<section class="rows">
    <div class="col-head"><span>按钮与危险态</span></div>
    <div class="inline-actions" style="padding: 8px 0; flex-wrap: wrap;">
      <button class="cmd-primary" type="button">主要操作</button>
      <button class="cmd-primary" type="button" disabled>禁用态</button>
      <button class="cmd-quiet outlined" type="button">次级操作</button>
      <button class="cmd-quiet danger" type="button">删除</button>
      <button class="cmd-quiet outlined mini alarm" type="button">定闹钟</button>
    </div>
  </section>`;
}

function buildChipsAndSwitchesBlock() {
  return `<section class="rows">
    <div class="col-head"><span>芯片与细线拨杆</span></div>
    <div class="inline-actions" style="padding: 8px 0; flex-wrap: wrap;">
      <button class="step-chip on" type="button">选中芯片</button>
      <button class="step-chip" type="button">普通芯片</button>
      <button class="ghost-chip" type="button">幽灵签</button>
      <button class="switch-thin" type="button" role="switch"
        aria-label="示例开启" aria-checked="true"></button>
      <button class="switch-thin off" type="button" role="switch"
        aria-label="示例关闭" aria-checked="false"></button>
    </div>
  </section>`;
}

export function buildComponentGalleryHtml() {
  const wheel = buildTimeWheelHtml('gallery-time', '08:00', { presets: [] });
  return `<div class="foreground-stack">
    ${buildButtonsBlock()}
    ${buildChipsAndSwitchesBlock()}
    <section class="rows">
      <div class="col-head"><span>空态（去封闭虚线框）</span></div>
      <div class="empty unboxed">今天暂无安排<br>
        <span class="row-meta">点右上角 + 新建第一场日程</span>
      </div>
    </section>
    <section class="rows">
      <div class="col-head"><span>时间鼓轮（roving tabindex）</span></div>
      <div data-wheel-slot="gallery-time">${wheel}</div>
    </section>
  </div>`;
}
