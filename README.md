<p align="center">
  <a href="https://qinmotech.github.io/IO-Docking/media/io-dock.mp4">
    <img src="assets/io-dock.webp" width="100%" alt="IO Dock 电脑 IO 扩展坞。透明上盖、元器件、电路板和白色底壳分层展开，再合拢旋转。点击观看八种应用演示。">
  </a>
</p>

<p align="center">
  <a href="https://qinmotech.github.io/IO-Docking/"><strong>打开在线控制台</strong></a> &nbsp;·&nbsp;
  <a href="https://qinmotech.github.io/IO-Docking/media/io-dock.mp4"><strong>▶ 观看 27 秒演示</strong></a> &nbsp;·&nbsp;
  <a href="#快速上手">快速上手</a> &nbsp;·&nbsp;
  <a href="https://raw.githubusercontent.com/QinmoTech/IO-Docking/main/firmware/io_dock-12-8.uf2">下载固件 v0.2.1</a> &nbsp;·&nbsp;
  <a href="Doc/Host_Protocol.md">通信协议</a>
</p>

## 读个传感器，还得建工程、写驱动、烧固件？

**IO Dock** 让你直接用电脑调试外设。接上陀螺仪，转一转就能看三轴曲线。换成电位器，在网页里切到 ADC，就能看到电压随旋钮变化。整个过程只用一套板卡固件。

这款基于 RP2040 的 IO 扩展坞通过 USB-C 连接电脑。需要批量测试时，可以用 [Python](sdk/python/README.md)、[C++](sdk/cpp/README.md) 或 [AI 智能体](skills/iodock/README.md) 操作同一块板卡。

<a href="https://qinmotech.github.io/IO-Docking/media/io-dock.mp4">
  <picture>
    <source media="(max-width: 600px)" srcset="assets/applications-mobile.jpg">
    <img src="assets/applications.jpg" width="100%" alt="八种应用动画示意，依次为陀螺仪三轴曲线、旋钮电压采样、按键检测、呼吸灯、灯带配色、双串口收发、Flash 芯片识别与雷达相机同步">
  </picture>
</a>

<p align="center"><sub>八种应用动画示意 · <a href="assets/io-dock-board.png">查看板卡实物</a> · <a href="Doc/RP2040_IO.md">查看引脚定义</a></sub></p>

## 快速上手

### 先读一次板载温度

1. 用 USB-C 数据线把 IO Dock 接到电脑，系统会识别出一个 USB 虚拟串口。
2. 用 Chrome 或 Edge 打开 [在线控制台](https://qinmotech.github.io/IO-Docking/)，点击「连接」，选择板卡对应的串口。
3. 切换到「ADC」，点击「温度」。看到 RP2040 的片上温度读数，就说明电脑已经能收发指令了。

<details>
<summary>在本地运行控制台</summary>

下载仓库后，在根目录运行以下命令，再用浏览器打开 `http://localhost:8000/`。本地入口为 [web/index.html](web/index.html)。

```bash
python -m http.server 8000 --bind 127.0.0.1 --directory web
```

</details>

### 接上外设，试试这几种用法

| 应用 | 怎么操作 |
| --- | --- |
| 陀螺仪 | 在「I2C」页点击「扫描总线」确认设备地址。要看三轴曲线，下载并打开 [MPU-6050 示例](demo/demo_mpu6050_iic.html)，连接板卡、唤醒传感器后开始采集。 |
| 电压与按键 | 在「ADC」页连续采样旋钮输出，或在「IO」页设置下降沿中断，按下按键时接收电平事件。 |
| 灯光控制 | 用 PWM 渐变做呼吸灯，或在「IO」页用 IO1 给 WS2812 灯带逐颗配色。固件 0.2.1 支持最多 200 颗灯珠。 |
| 通信调试 | 在「UART」页收发串口数据，或在「SPI」页选用 `Flash JEDEC ID` 模板读取芯片编号。 |
| 雷达与相机 | 打开 [Fast-LIVO 时序页](https://qinmotech.github.io/IO-Docking/timing.html)，按 [接线与校时指南](Doc/fast_livo_guide.md) 输出 1 Hz 秒脉冲、多路 10 Hz 触发和 GPRMC 时间报文。 |

### 用串口命令做自动化测试

串口终端设为 `115200 8N1`，每条命令以换行结束。先用 `PING` 检查连接，再用 `ADC TEMP` 读取片上温度。下方是一次示例交互，`>` 后面是要发送的命令。

```text
> PING
OK PING PONG 0.2.1
> ADC TEMP
OK ADC TEMP 27.300C
```

<details>
<summary>查看更多命令示例，包括数字输出、PWM、ADC 和动作序列</summary>

```text
> IO CFG IO1 OUT
OK IO CFG
> IO WRITE IO1 HIGH
OK IO WRITE
> PWM CFG PWM1 1000 50
OK PWM CFG PWM1 1000Hz 50%
> PWM START PWM1
OK PWM START
> ADC READ ADC0
OK ADC READ ADC0 2048 1650mV
> SEQ DEF blink "IO IO1 LOW@0; WAIT 200; IO IO1 HIGH@200; WAIT 200"
OK SEQ DEF
> SEQ RUN blink 0
OK SEQ RUN
```

</details>

## 能力一览

| 功能 | 规格与用法 |
| --- | --- |
| 数字 IO | 6 路输入输出，支持上拉、下拉、浮空、脉冲和边沿中断。IO1 可驱动 WS2812 灯带。 |
| PWM | 4 路输出，支持频率、占空比、极性、相位、同步启动与渐变。PWM2 和 PWM3 共享频率。在控制台输入 1–7 Hz 并点击「应用并启动」，即可输出占空比固定为 50% 的低频方波。全板同时支持一路低频方波。 |
| UART | 2 路串口，波特率、数据位、校验和停止位可配，支持接收透传。 |
| I²C | 1 路主机，支持总线扫描和寄存器读写，速率可选 100 kHz、400 kHz 或 1 MHz。 |
| SPI | 1 路全双工，支持配置模式、位序和位宽。 |
| ADC | 3 路 12 位输入，支持单次读取与连续采样，最高约 500 kSPS。高速回传时可能丢样，可在控制台核对实收点数。另可读取片上温度。 |
| 动作序列 | 按时间编排 IO、PWM 和等待动作，可重复执行，用于上电时序、按键模拟或批量验证。 |
| 事件上报 | 板卡主动报告 IO 电平变化、串口接收、ADC 越过阈值和序列完成事件。 |

## 协议

[通信协议手册](Doc/Host_Protocol.md) 列出了命令、参数范围、返回值与错误码。板卡支持两种编码，均可主动上报事件。

- [文本协议](protocol/protocol.html) 是默认模式，适合用串口终端逐条调试。
- [二进制协议](protocol/protocol_bin.html) 使用紧凑帧和 CRC 校验，适合自动化测试和连续数据采集。发送 `BIN ENTER` 即可切换。

常见事件包括 `EVT GPIO`、`EVT UART_RX`、`EVT ADC_THRESH` 和 `EVT SEQ_DONE`。

## 烧录固件

[下载 IO Dock v0.2.1 固件（io_dock-12-8.uf2）](https://raw.githubusercontent.com/QinmoTech/IO-Docking/main/firmware/io_dock-12-8.uf2)，然后任选一种方式进入烧写模式。

- 在 [在线控制台](https://qinmotech.github.io/IO-Docking/) 的「系统」页点击「进入烧写模式」。
- 通过串口发送 `BOOTLOADER`。
- 按住板载 BOOT 键再上电。

电脑识别到新 U 盘后，将 `.uf2` 文件复制进去，板卡会自动重启。重新连接后发送 `PING`，返回 `OK PING PONG 0.2.1` 即可确认版本。

SHA-256 `0eda504a98ef415805a5961efde6059a032c4f6bdcc83462acc9bd5aa10c0f8e`

## 目录结构

| 资源 | 用途 |
| --- | --- |
| [Web 控制台](web/index.html) · [时序页](web/timing.html) | 通过 Web Serial 调试板卡，配置 Fast-LIVO 同步任务。 |
| [Python SDK](sdk/python/README.md) · [C++ SDK](sdk/cpp/README.md) | 在上位机程序中控制板卡、采集数据。 |
| [iodock 技能](skills/iodock/SKILL.md) · [安装与命令行用法](skills/iodock/README.md) | 让 AI 智能体或本地脚本操作板卡。 |
| [MPU-6050](demo/demo_mpu6050_iic.html) · [多路 PWM 同步](demo/demo_lvi_handle.html) | 查看六轴数据采集、曲线绘制与多路触发示例。 |
| [引脚定义](Doc/RP2040_IO.md) · [Fast-LIVO 指南](Doc/fast_livo_guide.md) | 对照引脚接线，配置校时与开机运行。 |
| [电路板装配模型](enclosure/io-dock-pcb.step) | STEP 模型，含 USB-C 接口和 2×20 排针。PCB 板体约 54 × 35 × 1.6 mm。 |
| [外壳底座](enclosure/io-dock-base.stl) · [亚克力上盖](enclosure/io-dock-acrylic-cover.stl) | STL 模型，底座 61 × 41 × 12 mm，上盖 62 × 41 × 3 mm。 |
| [预编译固件](firmware/io_dock-12-8.uf2) · [历史固件](firmware/) | 下载 UF2 文件。 |
| [GitHub Pages 部署](.github/workflows/pages.yml) | 从 `web/` 发布网页控制台和演示视频。 |
