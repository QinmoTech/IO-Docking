<p align="center">
  <a href="https://qinmotech.github.io/IO-Docking/">
    <picture>
      <source media="(max-width: 575px), (min-width: 768px) and (max-width: 880px)" srcset="assets/io-dock-mobile.webp">
      <img src="assets/io-dock.webp" width="100%" alt="IO Dock，在浏览器里调试硬件。USB-C 直连，无需安装，支持离线使用。">
    </picture>
  </a>
</p>

<p align="center">
  <strong>IO Dock</strong> 集成示波器和六通道逻辑分析仪，支持八种协议解码、SWD 调试和 MicroPython 脱机运行。
</p>

<p align="center">
  <a href="https://qinmotech.github.io/IO-Docking/"><img src="assets/open-console.png" width="124" alt="打开工作台"></a> &nbsp;
  <a href="https://qinmotech.github.io/IO-Docking/media/io-dock.mp4"><img src="assets/watch-demo.png" width="114" alt="观看 27 秒演示"></a>
</p>

**在线体验**　用 Chrome 或 Edge [打开工作台](https://qinmotech.github.io/IO-Docking/)，点击「分析示例」看波形，无需板卡。

**离线使用**　用 USB-C 数据线连接板卡和电脑，打开 [iodock.local](http://iodock.local/)（[备用地址](http://192.168.77.1/)）。

<p align="center">
  <a href="https://qinmotech.github.io/IO-Docking/">
    <picture>
      <source media="(max-width: 575px), (min-width: 768px) and (max-width: 880px)" srcset="assets/workbench-mobile.webp">
      <img src="assets/workbench.webp" width="100%" alt="IO Dock 工作台概览，显示 1 kHz 示例波形，以及逻辑分析仪、示波器、串口助手、I²C、PWM 和 MicroPython 入口。">
    </picture>
  </a>
</p>

<p align="center">
  <a href="Doc/Guide.md#嵌入式调试工作台">使用指南</a> · <a href="https://raw.githubusercontent.com/QinmoTech/IO-Docking/main/firmware/io_dock-tools-1.3.2.uf2" title="下载 IO Dock v1.3.2 固件（UF2）">固件 v1.3.2</a> · <a href="Doc/Guide.md#烧录固件">安装说明</a>
</p>

### 八种用法　<sub>[查看操作步骤 →](Doc/Guide.md#八种用法)</sub>

<p align="center">
  <a href="Doc/Guide.md#八种用法">
    <picture>
      <source media="(max-width: 640px), (min-width: 768px) and (max-width: 920px)" srcset="assets/applications-mobile.webp">
      <img src="assets/applications.webp" width="100%" alt="查看八种用法的操作步骤，包括陀螺仪曲线、旋钮测压、按键检测、呼吸灯渐变、灯带配色、双串口收发、读取芯片 ID、雷达与相机同步。">
    </picture>
  </a>
</p>

**激光雷达与相机同步**　每秒给雷达授时一次，每 100 毫秒触发一次相机。

[打开同步示例 →](https://qinmotech.github.io/IO-Docking/#timing) · [接线与校时](Doc/fast_livo_guide.md)

<details>
<summary>开发资料、外壳模型与历史版本</summary>

| 资源 | 用途 |
| --- | --- |
| [板卡实物](assets/io-dock-board.png) · [引脚定义](Doc/RP2040_IO.md) | 对照板卡接线。 |
| [Python](sdk/python/README.md) · [C++](sdk/cpp/README.md) · [AI 控制](skills/iodock/README.md) · [通信协议](Doc/Host_Protocol.md) | 编写上位机程序和自动化测试脚本。 |
| [电路板装配模型](enclosure/io-dock-pcb.step) | STEP 模型，含 USB-C 接口和 2×20 排针。PCB 板体约 54 × 35 × 1.6 mm。 |
| [外壳底座](enclosure/io-dock-base.stl) · [亚克力上盖](enclosure/io-dock-acrylic-cover.stl) | STL 模型，底座 61 × 41 × 12 mm，上盖 62 × 41 × 3 mm。 |
| [工具版 UF2](firmware/io_dock-tools-1.3.2.uf2) · [所有固件](firmware/) | 下载 UF2 文件。 |
| [标准版 v0.2.1](https://github.com/QinmoTech/IO-Docking/tree/standard-v0.2.1) · [使用指南](https://github.com/QinmoTech/IO-Docking/blob/standard-v0.2.1/Doc/Guide.md) | 查看原版控制台、固件和说明。 |

</details>
