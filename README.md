# License Plate Studio

汽车车牌遮罩工具，选一张汽车照片，遮住车牌后导出

直接用浏览器打开 `index.html`，或将项目作为静态网站运行。请将 HTML、CSS 和 JS 文件保存在同一目录。

导入照片后，会在本地同时查找蓝牌和绿牌，每块车牌生成一个可独立调整的遮罩。再次识别会保留已有遮罩，补上缺少的车牌。定位依据颜色和轮廓，不读取号码。相似色块、反光、弱光和遮挡可能造成误识别或漏识别，导出前请逐块检查。

- 在画布或列表中选中遮罩，拖动内部可整体移动。遮罩太小时，先点「聚焦」。
- 「自由调整」下，拖圆角点调整透视，拖边上的方形中点调整宽高。按住 Alt（Mac 上的 Option）可暂时关闭直角吸附。
- 切换到「等比缩放」或按住 Shift 拖动角点，固定对角并保持形状。双指或滚轮缩放的是照片视图。
- 手机底部可以切换「遮罩」「颜色」「微调」，再次点选当前工具可收起面板。桌面右侧设置可以分组折叠。
- 点「原图」对比，点「预览」检查车牌是否遮全。确认后点右上角「导出」，选好格式和尺寸，再点「生成图片」。图片可以直接下载或打开。支持文件分享的手机也可以从系统菜单保存。

界面配色、组件和布局见 [DESIGN.md](DESIGN.md)。

## 在 Node.js 中调用遮罩核心

`mask-core.js` 负责蓝牌和绿牌定位、车身取色和遮罩绘制。批处理脚本负责文件遍历、解码及编码。对每张图可调用同一组函数：

```js
const { detectMasks, paint } = require("./mask-core.js");

function maskPhoto(ctx, sample) {
  const { width, height } = ctx.canvas; // 画布上已绘制原图
  const masks = detectMasks(sample, width, height);
  for (const mask of masks) paint(ctx, mask, width, height);
  return masks.length;
}
```

`ctx` 是兼容 Canvas 2D 的上下文。`sample` 为同一张图的等比例采样，格式为 `{ w, h, d }`，其中 `d` 为逐行排列的 RGBA 字节数组。网页取最长边 1400 像素以内的采样。

`detectMasks` 按得分从高到低返回遮罩数组，未找到时返回空数组。自动遮罩的 `plate` 为 `"blue"` 或 `"green"`。原有的 `detectMask` 仍返回得分最高的一块遮罩或 `null`。

手动指定时可用 `newMask(q, sample, width, height, id)`，四个角点使用 0～1 的归一化坐标，从左上角起顺时针排列。

运行核心自检：`node --test`。
