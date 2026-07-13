# Calendar

日历不但想要做**计划**，还想看到自己的**执行情况**——所以做了这个日历。

每天分「计划 / 实际」两列对照，配每日清单和周/月目标，方便复盘"想做的"和"实际做的"差在哪。纯本地，数据存本机 SQLite，可当网页用，也能打包成单文件 Windows 桌面程序。

## 运行

浏览器 / 开发：

```bash
pip install -r requirements.txt
uvicorn main:app --reload      # 或双击 start.bat
```

打开 http://localhost:8000

桌面程序（Windows 11）：双击 `build_exe.bat` 打包，产物 `dist/Calendar.exe`，双击即用（调用系统 WebView2，无需装 Python）。

## 说明

- 技术栈：FastAPI + SQLite 后端，原生 ES6 前端，pywebview + PyInstaller 桌面打包。
- 数据存于 `calendar.db`（自动建表），也可在应用「设置」里切换保存文件夹；属个人数据，已 `.gitignore` 排除，请自行备份。
