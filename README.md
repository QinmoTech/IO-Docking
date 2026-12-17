<p align="center">
  <a href="https://qinmotech.github.io/IO-Docking/media/io-dock.mp4">
    <img src="assets/io-dock.webp" width="100%" alt="IO Dock 电脑 IO 扩展坞。透明上盖、元器件、电路板和白色底壳分层展开，再合拢旋转。点击观看八种应用演示。">
  </a>
</p>

<p align="center">
  <a href="https://qinmotech.github.io/IO-Docking/"><strong>打开在线控制台</strong></a> &nbsp;·&nbsp;
  <a href="https://qinmotech.github.io/IO-Docking/media/io-dock.mp4"><strong>▶ 观看 27 秒演示</strong></a> &nbsp;·&nbsp;
  <a href="#快速上手">快速上手</a> &nbsp;·&nbsp;
  <a href="https://raw.githubusercontent.com/QinmoTech/IO-Docking/feature/iodock-16m-tools/firmware/io_dock-tools-1.0.0.uf2">下载工具版 v1.0.0</a> &nbsp;·&nbsp;
  <a href="https://raw.githubusercontent.com/QinmoTech/IO-Docking/main/firmware/io_dock-12-8.uf2">下载标准版 v0.2.1</a> &nbsp;·&nbsp;
  <a href="Doc/Host_Protocol.md">通信协议</a>
</p>

## 读个传感器，还得建工程、写驱动、烧固件？

**IO Dock** 让你直接用电脑调试外设。接上陀螺仪，转一转就能看三轴曲线。换成电位器，在网页里打开模拟波形，就能看到电压随旋钮变化。整个过程只用一套板卡固件。

这款基于 RP2040 的 IO 扩展坞通过 USB-C 连接电脑。需要批量测试时，可以用 [Python](sdk/python/README.md)、[C++](sdk/cpp/README.md) 或 [AI 智能体](skills/iodock/README.md) 操作同一块板卡。

<a href="https://qinmotech.github.io/IO-Docking/media/io-dock.mp4">
  <picture>
    <source media="(max-width: 600px)" srcset="assets/applications-mobile.jpg">
    <img src="assets/applications.jpg" width="100%" alt="八种应用动画示意，依次为陀螺仪三轴曲线、旋钮电压采样、按键检测、呼吸灯、灯带配色、双串口收发、Flash 芯片识别与雷达相机同步">
  </picture>
</a>

<p align="center"><sub>八种应用动画示意 · <a href="assets/io-dock-board.png">查看板卡实物</a> · <a href="Doc/RP2040_IO.md">查看引脚定义</a></sub></p>

## 快速上手

### 通过 USB 网卡打开板载控制台

1. 首次使用时，按本文的[烧录步骤](#烧录固件)安装工具版 **v1.0.0**。4、8、16 MiB 板卡共用一个 UF2，功能相同。
2. 用 USB-C 数据线连接板卡，等待电脑识别 CDC-NCM 网卡并通过 DHCP 获取地址。
3. 在浏览器输入 **`http://iodock.local/`**。页面从板卡加载并自动连接，进入「测量 → 模拟波形」，点击「连续采样与阈值」和「温度」即可读取片上温度。

也可以打开 `http://192.168.77.1/`，或通过板卡的 DNS 访问 `http://iodock.usb/`。多网卡环境下，浏览器有时会先向其他 DNS 查询 `.usb`，遇到域名解析失败时可直接使用 IP。板载控制台和时序页均可离线使用。

板卡通过 DHCP 分配 `192.168.77.2/30`，DNS 为 `192.168.77.1`，仅建立直连网段的路由。Windows 10 实测使用系统自带的 `UsbNcm`、`usbser` 和 `WinUSB` 驱动。控制台一次接受一个网页会话，串口程序打开并置位 DTR 后会接管控制。关闭串口程序后可点击网页的「连接板卡」。

### 嵌入式调试工作台

工具版 v1.0.0 将常用操作集中在六个工作区。打开「概览」可以查看供电后各引脚的方向、电平和资源占用。点击对应行即可进入操作页。右上角「设置」可查看固件版本、Flash 容量和板卡配置，底部「命令终端」可直接发送文本命令。

| 工作区 | 常用操作 |
| --- | --- |
| 概览 | 给引脚取别名，查看最近 30 秒的模拟读数，给会话记录加标记。支持按类型筛选并导出最近 1,000 条记录中的匹配项。 |
| 测量 | 「数字波形」提供六路计量、触发和协议解码。「模拟波形」提供示波器、A/B 游标、交流 RMS、FFT、增益与偏移校准。两种波形都可叠加参考和定位异常。 |
| 通信 | 双串口支持按换行或固定字节数分帧，按行绘制最多六列数字，并可生成和解析 Modbus RTU 03/04 报文、核对 CRC。I²C 支持恢复总线和读取部分器件 ID。I²C 寄存器读取及 8 位 SPI 传输可生成 MicroPython 脚本。 |
| 引脚 | 设置数字 IO、事件和 WS2812 灯带。用「PWM 与脉冲」输出低频脉冲或扫频，用「精准时序」配置 PPS、相机触发、电脑 UTC 校时与 GPRMC。 |
| 自动化 | 在「自动检查」中选择数字周期、模拟电压范围、引脚电平、ADC 单点电压或 I²C 寄存器，设置次数和间隔，可勾选「失败即停」并导出 CSV。后面三项可生成脚本。另有 MicroPython 编辑器和动作序列。 |
| SWD 调试 | 目标板独立供电，使用 3.3 V 逻辑并共地。IO5 接 SWCLK，IO6 接 SWDIO，IO4 可选接 nRESET。先「读取 DPIDR」检查单目标应答，再在 IDE 中选择 CMSIS-DAP v2 和 SWD。会话中可查看最近的传输结果。 |

**保存一次调试**　在「概览」输入工程名，点击「保存到本机」。工程包含采集参数、当前和参考波形、检查规则、通信参数、引脚别名与脚本草稿。浏览器按访问地址保存工程。切换电脑或在 `.local` 和 IP 地址间切换时，可用「导出」和「导入工程」传递 JSON 文件。打开工程后，输出和脚本需要手动启动。

**脱机运行**　在「自动化 → MicroPython」载入示例并运行，确认日志后点击「保存到板卡」和「启用开机运行」。板卡下次上电时会执行已保存的 `main.py`。如启用了 SEQ 开机任务，请先关闭该任务并保存配置。

逻辑分析仪、脚本执行、SWD 和动作序列共用板卡资源，切换前请结束当前任务。逻辑分析仪采集时临时接管六路 IO，结束后恢复原引脚配置。详见[工具版命令与资源限制](Doc/Host_Protocol.md#12-工具版扩展)。

### 输出并检查 1 Hz 脉冲

1. 用跳线将 PWM1 接到空闲的 IO1 输入。打开「引脚 → PWM 与脉冲」，在 PWM1 填入 `1 Hz` 和 `25%`，点击「应用并启动」。此时每周期 1 秒，高电平持续 250 ms。
2. 打开「测量 → 数字波形」，选择 IO1，在「周期检查」填入 `1000 ms` 和容差，例如 `±10 ms`。点击「按周期配采样」和「单次采集」。
3. 点击「检查当前波形」。两次相邻上升沿确定一个完整周期。超差时可用「定位异常」跳到提前的边沿或预期上升沿位置。如果采集窗口内不足两个上升沿，请延长窗口。
4. 用「设为参考」保留当前波形。再采集时，虚线参考按触发位置对齐。点击「循环验证」可重复实测，也可在「自动检查」中回放已保存的波形。结束后回到 PWM1 点击「停止」。

四路同时启动时，在「多路脉冲与扫频」勾选 PWM1–4，设置起始频率 `1 Hz`、脉宽 `250000 µs`、次数 `3`，点击「启动所选」。次数 `0` 表示连续输出。指定结束频率时，周期按脉冲序号线性变化，脉宽固定。控制会话断开后，手动启动的独立脉冲会停止。

### 捕捉偶发故障

- **数字毛刺**　将信号接 IO1，选择 1 MHz、16,384 点、短低脉冲，脉宽上限填 10 点，预触发选 50%。低脉冲持续不超过 10 个采样点时，波形上的 T 对准脉冲结束沿。要同时判断多个信号，选择「组合电平」，例如 `10xxxx` 表示 IO1 高且 IO2 低。
- **模拟跌落**　在示波器中选择下降沿和阈值，预触发选 75%，可查看阈值前的变化。单次触发最多 4,096 点。选择「连续刷新」时，窗口之间有回传间隔。频谱使用去直流的 Hann 窗，读数为电压峰值估计。
- **高速采集**　在「模拟波形」点击「连续采样与阈值」，选择「高速 50,000 点」，勾选「板端缓存后回传」，点击「开始」。500 kSPS 采集 100 ms 后，点击「示波器回看」或导出 CSV。
- **波形复查**　在「模拟波形」打开模拟 CSV，在「数字波形」打开六通道数字 CSV。串口波形可用「估算波特率」尝试匹配常用速率，再核对帧内容和校验。

普通数字采集最高请求 24 MHz、65,536 点。启用预触发、短脉冲或组合电平后，最高 1 MHz、16,384 点。网页自动限制可选范围。选择板端缓存时，ADC 与逻辑分析仪及脚本共用内存，采集前请先保存需要留存的波形。

### 用逻辑分析仪读协议

例如，查看串口输出时，把目标设备的 TX 接 IO1，GND 接 GND。选择 **UART**，填写发送端的波特率，点击 **单次采集**，再让设备发一条消息。网页按实际采样率分析，同步显示波形、十六进制数和可打印字符。

| 分析模式 | 默认信号线 | 可查看的数据 |
| --- | --- | --- |
| UART | IO1 数据 | 5–8 位数据、奇偶校验、1 或 2 个停止位、反相、校验与帧错误 |
| Modbus RTU | IO1 收发器逻辑侧 | 站号、功能码、完整报文、帧间隔与 CRC 校验。默认 9600、8E1 |
| I²C | IO1 SDA，IO2 SCL | START、重复 START、7 位和 10 位地址、读写方向、数据、ACK / NACK、STOP |
| SPI | IO1 SCLK，IO2 MOSI，IO3 MISO，IO4 CS | 模式 0–3、4–16 位字长、MSB / LSB、片选极性。CS 和未接的数据线可选「无」 |
| 1-Wire | IO1 数据 | 标准速率复位、存在脉冲和按低位优先排列的字节 |
| WS2812 | IO1 数据 | 800 kHz GRB 灯珠数据，按 RGB 色值展示 |
| NEC 红外 | IO1 解调输出 | 标准或扩展地址、命令、反码校验与重复码 |
| PWM | IO1 电平 | 逐周期频率、高低脉宽和占空比。测 1 Hz 时选 10 kHz、65,536 点 |

选择协议会带入推荐的采样率、点数和触发方式。手动调整后可用「推荐采样」恢复。波形保留在当前页，切换协议、换通道或改参数都会重新分析。用滚轮缩放，点击两处放置 A/B 时间游标。搜索和「仅异常」可以一起使用，「导出结果 CSV」保存当前筛选命中的全部记录。

要留存原始波形，可导出六通道 CSV 或 VCD。以后打开本地控制台，选择「打开波形 CSV」即可离线复查。波形 CSV 包含时间与六路电平，复查时重新选择协议和通道。如果 I²C 波形从 START 后开始，网页会标记首个地址需要确认。

### 通过 USB 串口读取板载温度

1. 用 USB-C 数据线把 IO Dock 接到电脑，系统会识别出一个 USB 虚拟串口。
2. 用 Chrome 或 Edge 打开本分支的 [本地控制台](web/index.html)，点击「连接板卡」，选择对应串口。
3. 在「测量 → 模拟波形」点击「连续采样与阈值」，再点击「温度」。页面会显示 RP2040 的片上温度。

[在线控制台](https://qinmotech.github.io/IO-Docking/) 由 `main` 分支发布。使用 v1.0.0 工作台时，请打开板载页面或下载本分支的 `web/` 目录。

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
| 陀螺仪 | 在「通信 → I²C」点击「扫描总线」确认设备地址。要看三轴曲线，下载并打开 [MPU-6050 示例](demo/demo_mpu6050_iic.html)，连接板卡、唤醒传感器后开始采集。 |
| 电压与按键 | 在「测量 → 模拟波形」连续采样旋钮输出，或在「引脚 → 数字 IO」设置下降沿中断，按下按键时接收电平事件。 |
| 灯光控制 | 用 PWM 渐变做呼吸灯，或在「引脚 → 数字 IO」用 IO1 给 WS2812 灯带逐颗配色。固件 0.2.1 支持最多 200 颗灯珠。 |
| 通信调试 | 在「通信 → 双串口」收发串口数据，或在「通信 → SPI」选用 `Flash JEDEC ID` 模板读取芯片编号。 |
| 雷达与相机 | 打开 [Fast-LIVO 时序页](https://qinmotech.github.io/IO-Docking/timing.html)，按 [接线与校时指南](Doc/fast_livo_guide.md) 输出 1 Hz 秒脉冲、多路 10 Hz 触发和 GPRMC 时间报文。 |

### 用串口命令做自动化测试

串口终端设为 `115200 8N1`，每条命令以换行结束。先用 `PING` 检查连接，再用 `ADC TEMP` 读取片上温度。下方是一次示例交互，`>` 后面是要发送的命令。

```text
> PING
OK PING PONG 1.0.0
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
| PWM | 4 路硬件 PWM 支持频率、占空比、极性、相位、同步启动与渐变。硬件 PWM2 和 PWM3 共用计数器。工具版 v1.0.0 的四路独立脉冲支持 0.01–1,000 Hz，两个电平各至少 100 µs。旧固件的 1–7 Hz 使用共享的单路 50% 方波 TICK。 |
| UART | 2 路串口，波特率、数据位、校验和停止位可配，支持接收透传。 |
| I²C | 1 路主机，支持总线扫描和寄存器读写，速率可选 100 kHz、400 kHz 或 1 MHz。 |
| SPI | 1 路全双工，支持配置模式、位序和位宽。 |
| ADC | 3 路 12 位输入，支持单次读取、连续采样和片上温度。工具版支持板端缓存 50,000 点。使用流式回传时，请核对实收点数。 |
| 动作序列 | 按时间编排 IO、PWM 和等待动作，可重复执行，用于上电时序、按键模拟或批量验证。 |
| 事件上报 | 板卡主动报告 IO 电平变化、串口接收、ADC 越过阈值和序列完成事件。 |

## 协议

[通信协议手册](Doc/Host_Protocol.md) 列出了命令、参数范围、返回值与错误码。板卡支持两种编码，均可主动上报事件。

- [文本协议](protocol/protocol.html) 是默认模式，适合用串口终端逐条调试。
- [二进制协议](protocol/protocol_bin.html) 使用紧凑帧和 CRC 校验，适合自动化测试和连续数据采集。发送 `BIN ENTER` 即可切换。

常见事件包括 `EVT GPIO`、`EVT UART_RX`、`EVT ADC_THRESH` 和 `EVT SEQ_DONE`。

## 烧录固件

| 固件 | 用途 | SHA-256 |
| --- | --- | --- |
| [工具版 v1.0.0](https://raw.githubusercontent.com/QinmoTech/IO-Docking/feature/iodock-16m-tools/firmware/io_dock-tools-1.0.0.uf2) | 4 / 8 / 16 MiB 通用，含 USB 网卡与离线工作台、四路独立脉冲、六路逻辑分析、模拟波形、自动检查、MicroPython 和 CMSIS-DAP v2 | `906a3c2fcb5ac70dc29b5c3c163974dac95f752a7aa07557fb59d0cb2d19bb02` |
| [标准版 v0.2.1](https://raw.githubusercontent.com/QinmoTech/IO-Docking/main/firmware/io_dock-12-8.uf2) | 通过 USB 串口使用标准版控制台与 SDK | `0eda504a98ef415805a5961efde6059a032c4f6bdcc83462acc9bd5aa10c0f8e` |

先下载所需的 UF2，再任选一种方式进入烧写模式。

- 点击控制台右上角「设置」，选择「进入烧写模式」。
- 通过串口发送 `BOOTLOADER`。
- 按住板载 BOOT 键再上电。

将 `.uf2` 复制到 `RPI-RP2` 盘，等待板卡重启。工具版可直接访问 `http://iodock.local/`，在「设置」中核对版本与 Flash 容量。也可以发送 `PING`，工具版返回 `OK PING PONG 1.0.0`。

### 4 MiB 板卡的 Flash 占用

工具版启动时读取 Flash 的 JEDEC 容量，自动选择脚本和配置区。v1.0.0 在 4 MiB 板上的布局如下。

| 用途 | Flash 偏移 | 容量 |
| --- | --- | ---: |
| 固件、MicroPython 和板载网页 | `0x000000–0x074FFF` | 468 KiB |
| 未分配空间 | `0x075000–0x3F3FFF` | 3,580 KiB |
| MicroPython 脚本双槽 | `0x3F4000–0x3FDFFF` | 40 KiB |
| 设备配置双槽 | `0x3FE000–0x3FFFFF` | 8 KiB |

UF2 文件为 950,784 字节，含 1,857 个块的头部和填充。实际程序为 475,384 字节，按 4 KiB 扇区取整占 468 KiB。加上脚本和配置预留的 48 KiB，共占 516 KiB（12.60%），剩余约 3.50 MiB。单个脚本上限为 16 KiB。第三方许可可从板卡的 `/licenses.txt` 查看。

### v1.0.0 验证记录

- **4 MiB 实板**　整片 Flash 两次回读一致，程序区与 UF2 载荷逐字节匹配。通过 17 项文本协议、21 项二进制协议测试，覆盖 IO、PWM、双串口、I²C 空总线、SPI、ADC、动作序列和时序。四路同步 1 Hz、25% 脉冲用 GPIO 读回核对。双 UART 和 SPI 数据收发使用片内回环。
- **网页和调试**　Chrome、Edge 通过 CDC-NCM 打开板载页面，完成 65,536 点数字采集、50,000 点模拟采集、自动检查、脚本执行和重连。八种解码使用已知波形验证。WinUSB 验证了 CMSIS-DAP 连接、时钟配置、互斥、无目标应答和断开。
- **存储**　16 KiB 脚本保存后经复位自动执行，逐字节读回一致。4、8、16 MiB 双槽布局通过 210 个模拟掉电中断点测试。
- **ADC 吞吐**　二进制实时流在 100 kSPS 下连续 5 秒收齐 500,000 点。500 kSPS 实时流在 50–200 ms 窗口出现过丢样。使用板端缓存后，ADC0–2 逐路在 500 kSPS × 100 ms 下均收齐 50,000 点。
- **待外设验证**　外接 SWD 目标的烧录、单步和复位，I²C 实际器件识别和卡死恢复，灯带点亮，外部仪器对时序和电压精度的校验，以及 8/16 MiB 实板和物理断电重启。

## 目录结构

| 资源 | 用途 |
| --- | --- |
| [Web 控制台](web/index.html) · [时序页](web/timing.html) | 板载页面通过 USB 网卡自动连接，本地或在线页面通过 Web Serial 连接。 |
| [Python SDK](sdk/python/README.md) · [C++ SDK](sdk/cpp/README.md) | 在上位机程序中控制板卡、采集数据。 |
| [iodock 技能](skills/iodock/SKILL.md) · [安装与命令行用法](skills/iodock/README.md) | 让 AI 智能体或本地脚本操作板卡。 |
| [MPU-6050](demo/demo_mpu6050_iic.html) · [多路 PWM 同步](demo/demo_lvi_handle.html) | 查看六轴数据采集、曲线绘制与多路触发示例。 |
| [引脚定义](Doc/RP2040_IO.md) · [Fast-LIVO 指南](Doc/fast_livo_guide.md) | 对照引脚接线，配置校时与开机运行。 |
| [电路板装配模型](enclosure/io-dock-pcb.step) | STEP 模型，含 USB-C 接口和 2×20 排针。PCB 板体约 54 × 35 × 1.6 mm。 |
| [外壳底座](enclosure/io-dock-base.stl) · [亚克力上盖](enclosure/io-dock-acrylic-cover.stl) | STL 模型，底座 61 × 41 × 12 mm，上盖 62 × 41 × 3 mm。 |
| [工具版 UF2](firmware/io_dock-tools-1.0.0.uf2) · [所有固件](firmware/) | 下载 UF2 文件。 |
| [GitHub Pages 部署](.github/workflows/pages.yml) | 从 `web/` 发布网页控制台和演示视频。 |
