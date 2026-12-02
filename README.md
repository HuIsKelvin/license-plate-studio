# License Plate Studio

汽车车牌遮罩工具，选一张汽车照片，遮住车牌后导出

直接用浏览器打开 `index.html`，或将项目作为静态网站运行。请将 HTML、CSS 和 JS 文件保存在同一目录。

## 在 Node.js 中调用遮罩核心

`mask-core.js` 负责绿色车牌定位、车身取色和遮罩绘制。批处理脚本负责文件遍历、解码及编码。对每张图可调用同一组函数：

```js
const { detectMask, paint } = require("./mask-core.js");

function maskPhoto(ctx, sample) {
  const { width, height } = ctx.canvas; // 画布上已绘制原图
  const mask = detectMask(sample, width, height);
  if (!mask) return false; // 无可靠候选，留待人工处理
  paint(ctx, mask, width, height);
  return true;
}
```

`ctx` 是兼容 Canvas 2D 的上下文。`sample` 为同一张图的等比例采样，格式为 `{ w, h, d }`，其中 `d` 为逐行排列的 RGBA 字节数组。网页取最长边 1400 像素以内的采样。自动识别每次返回得分最高的一块绿色车牌，批量输出前应复核覆盖范围。手动指定时可用 `newMask(q, sample, width, height, id)`，四个角点使用 0～1 的归一化坐标，从左上角起顺时针排列。

运行核心自检：`node --test`。
