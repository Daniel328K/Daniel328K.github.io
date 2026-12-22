# Daniel328K.github.io

Daniel Ma 的个人主页，使用纯 HTML、CSS 和 JavaScript 构建，可直接部署到 GitHub Pages，不需要后端服务。

## 页面

- `index.html`：个人主页，包含顶部页面切换、个人简介与可滚动的信息区。
- `travel.html`：3D 交互式旅行地球仪，支持国家高亮、城市标记、旅行详情与照片灯箱。
- `styles.css`：全站基础样式与主页响应式布局。
- `travel.css`：Travel 页面专用视觉与响应式样式。
- `script.js`：主页年份更新与进入视口动效。
- `travel.js`：地球仪、旅行数据、详情面板、统计和交互逻辑。
- `preview-server.js`：零依赖的本地静态预览服务器。

## 本地预览

页面通过 `fetch()` 读取 JSON 与 GeoJSON，因此请使用本地 HTTP 服务预览，不要直接双击 HTML 文件。

```powershell
node preview-server.js
```

也可以使用任意静态服务器，例如 `python -m http.server 4173`。打开 `http://localhost:4173/travel.html`。

## 旅行数据

所有旅行记录统一保存在 `data/travel.json`，地球仪核心代码不包含任何个人旅行信息。当前 `countries` 数组为空，因为仓库中没有已经确认的旅行记录；`recordTemplate` 仅用于展示字段结构。

确认某次旅行后，在 `countries` 中添加一条记录。核心字段如下：

- `countryCode`：ISO 3166-1 两位国家代码，例如 `CN`、`JP`、`FR`，用于匹配国家边界与旗帜。
- `countryNameZh` / `countryNameEn`：国家中文名称与英文名称。
- `continent`：可选；未填写时由 GeoJSON 自动推导。
- `visited`：`true` 表示已访问；未访问国家不需要写入记录。
- `visitDate` / `visitDates`：旅行日期，建议使用 `YYYY`、`YYYY-MM` 或 `YYYY-MM-DD`。多次旅行可在 `visitDates` 中填写多个日期。
- `cities`：访问过的城市数组，每项支持 `name`、`nameZh`、`lat`、`lng`、`visitDate`、`note`、`photos`。
- `photos`：国家照片数组。每项可写照片路径字符串，或 `{ "src", "caption", "alt" }` 对象。
- `notes`：个人旅行备注，支持换行。
- `visits`：可选的高级结构，用对象数组分别记录多次旅行的日期、城市、备注和照片。

示例结构：

```json
{
  "countryCode": "XX",
  "countryNameZh": "国家中文名",
  "countryNameEn": "Country Name",
  "continent": "",
  "visited": true,
  "visitDate": "",
  "visitDates": [],
  "cities": [
    {
      "name": "City Name",
      "nameZh": "城市中文名",
      "lat": null,
      "lng": null,
      "visitDate": "",
      "note": "",
      "photos": []
    }
  ],
  "photos": [],
  "notes": ""
}
```

新增照片放入 `assets/travel/` 下按国家或城市划分的目录，再在 JSON 中填写相对路径，例如 `assets/travel/XX/city.jpg`。图片不存在时，详情面板会显示不可用占位，不会中断页面。

统计数字全部由 JSON 自动计算：

- `Countries Visited`：`visited: true` 的国家数量。
- `Cities Explored`：已访问国家中的唯一城市数量。
- `Continents Explored`：已访问国家对应的大洲数量。
- `Total Trips`：各已访问国家的旅行次数总和；优先读取 `visits`，其次读取 `visitDates`，没有日期时按至少一次旅行计算。

## Travel 页面功能

- Globe.gl 2.32.4 + Three.js 渲染完整 3D 地球，依赖文件已放在 `assets/vendor/`。
- 本地 Natural Earth 1:110m GeoJSON 绘制 177 个国家与地区边界。
- 自动缓慢旋转；拖动时暂停，停止操作约 2.6 秒后恢复。
- 鼠标与触摸均可旋转，滚轮与双指手势可缩放，并限制缩放范围。
- 悬停显示国家英文名或城市名；点击国家或城市打开旅行详情。
- 页面进入后台时暂停 WebGL 动画，返回后恢复；支持减少动态效果偏好。
- 地球贴图位于 `assets/travel/textures/`，国旗按需从 FlagCDN 加载并在失败时回退为国家代码。

## 数据与图形来源

- 国家边界：Natural Earth `ne_110m_admin_0_countries`。
- Globe.gl、Three.js、three-globe：MIT License。
- 地球与星空贴图：Three Globe 官方示例资源。
