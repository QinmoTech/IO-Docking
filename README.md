<p align="center">
  <a href="https://qinmotech.github.io/IO-Docking/media/io-dock.mp4">
    <img src="assets/io-dock.webp" width="100%" alt="IO Dock 电脑 IO 扩展坞。透明上盖、元器件、电路板和白色底壳分层展开，再合拢旋转。点击观看八种应用演示。">
  </a>
</p>

<p align="center">
  <a href="https://qinmotech.github.io/IO-Docking/"><strong>打开在线控制台</strong></a> &nbsp;·&nbsp;
  <a href="https://qinmotech.github.io/IO-Docking/media/io-dock.mp4"><strong>▶ 观看 27 秒演示</strong></a> &nbsp;·&nbsp;
  <a href="#快速上手">快速上手</a> &nbsp;·&nbsp;
  <a href="https://raw.githubusercontent.com/QinmoTech/IO-Docking/feature/iodock-16m-tools/firmware/io_dock-tools-0.3.0-beta.3.uf2">下载工具版 v0.3.0-beta.3</a> &nbsp;·&nbsp;
  <a href="https://raw.githubusercontent.com/QinmoTech/IO-Docking/main/firmware/io_dock-12-8.uf2">下载标准版 v0.2.1</a> &nbsp;·&nbsp;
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

### 通过 USB 网卡打开板载控制台

1. 首次使用时，按本文的[烧录步骤](#烧录固件)安装工具版 **v0.3.0-beta.3**。4、8、16 MiB 板卡共用一个 UF2，功能相同。
2. 用 USB-C 数据线连接板卡，等待电脑识别 CDC-NCM 网卡并通过 DHCP 获取地址。
3. 在浏览器输入 **`http://iodock.local/`**。页面从板卡加载并自动连接，打开「ADC」后点击「温度」即可读取片上温度。

也可以打开 `http://192.168.77.1/`，或通过板卡的 DNS 访问 `http://iodock.usb/`。多网卡环境下，浏览器有时会先向其他 DNS 查询 `.usb`，遇到域名解析失败时可直接使用 IP。板载控制台和时序页均可离线使用。

板卡通过 DHCP 分配 `192.168.77.2/30`，DNS 为 `192.168.77.1`，仅建立直连网段的路由。Windows 10 实测使用系统自带的 `UsbNcm`、`usbser` 和 `WinUSB` 驱动。控制台一次接受一个网页会话，串口程序打开并置位 DTR 后会接管控制。关闭串口程序后可点击网页的「连接板卡」。

### 使用工具版的三个新页签

| 页签 | 第一次使用 |
| --- | --- |
| 逻辑分析仪 | 将 3.3 V 逻辑信号接到 IO1–IO6 并共地。选择协议，核对通道，点击「单次采集」。点击结果行可放大对应波形。 |
| MicroPython | 点击「运行」试用编辑器中的温度和 ADC 示例。需要脱机运行时，依次点击「保存到板卡」和「启用开机运行」。只给板卡供电时也会执行已保存的 `main.py`。 |
| SWD 调试 | 目标板独立供电并共地，采用 3.3 V 信号。IO5 接 SWCLK，IO6 接 SWDIO，IO4 可选接 nRESET。在调试软件中选择 CMSIS-DAP v2 和 SWD，网页可查看请求数量或释放调试引脚。 |

逻辑分析仪、脚本执行、SWD 和动作序列共用板卡资源，切换前请结束当前任务。逻辑分析仪采集时临时接管六路 IO，结束后恢复原引脚配置。开启脚本自启动前，请先关闭 SEQ 开机运行并保存配置。详见[工具版命令与资源限制](Doc/Host_Protocol.md#12-工具版扩展)。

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
| ADC | 3 路 12 位输入，支持单次读取、连续采样和片上温度。「高速短采」预设为 500 kSPS、10 ms。高速长窗口可能丢样，请在控制台核对实收点数。 |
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
| [工具版 v0.3.0-beta.3](https://raw.githubusercontent.com/QinmoTech/IO-Docking/feature/iodock-16m-tools/firmware/io_dock-tools-0.3.0-beta.3.uf2) | 4 / 8 / 16 MiB 通用，含 USB 网卡与板载网页、CMSIS-DAP v2、六通道采集与协议解码、MicroPython 和原有串口功能 | `af40d795d40ca56276523ad6e70dc229fe91054d86749b0255515b95a753ee26` |
| [标准版 v0.2.1](https://raw.githubusercontent.com/QinmoTech/IO-Docking/main/firmware/io_dock-12-8.uf2) | 通过 USB 串口使用标准版控制台与 SDK | `0eda504a98ef415805a5961efde6059a032c4f6bdcc83462acc9bd5aa10c0f8e` |

先下载所需的 UF2，再任选一种方式进入烧写模式。

- 在 [在线控制台](https://qinmotech.github.io/IO-Docking/) 的「系统」页点击「进入烧写模式」。
- 通过串口发送 `BOOTLOADER`。
- 按住板载 BOOT 键再上电。

将 `.uf2` 复制到 `RPI-RP2` 盘，等待板卡重启。工具版可直接访问 `http://iodock.local/`，在「系统」页核对版本与 Flash 容量。也可以发送 `PING`，工具版返回 `OK PING PONG 0.3.0-beta.3`。

### 4 MiB 板卡的 Flash 占用

工具版启动时读取 Flash 的 JEDEC 容量，自动选择脚本和配置区。v0.3.0-beta.3 在 4 MiB 板上的布局如下。

| 用途 | Flash 偏移 | 容量 |
| --- | --- | ---: |
| 固件、MicroPython 和板载网页 | `0x000000–0x059FFF` | 360 KiB |
| 未分配空间 | `0x05A000–0x3F3FFF` | 3,688 KiB |
| MicroPython 脚本双槽 | `0x3F4000–0x3FDFFF` | 40 KiB |
| 设备配置双槽 | `0x3FE000–0x3FFFFF` | 8 KiB |

UF2 文件包含块头和填充。实际程序为 367,552 字节，按 4 KiB 扇区计算占用 360 KiB。加上脚本和配置预留的 48 KiB，合计占 9.96%，剩余约 3.60 MiB。单个脚本上限为 16 KiB。系统页显示当前板卡容量和分区占用，第三方许可可从板卡的 `/licenses.txt` 查看。

**实板验证**　4 MiB RP2040 已从完整 UF2 启动。16 KiB 脚本保存后可在复位时自动运行，读回内容与原文件一致。已验证设备配置恢复、USB 网卡自动获取地址和 DNS、WinUSB 的 SWD 连接与断开、六路 IO、四路 PWM 逐路 1 Hz、两路 UART、I²C 空总线、SPI、ADC、序列和时序。Chrome 和 Edge 均通过板载网页完成 65,536 点采集与重连。八种分析模式用已知波形验证，UART 另用片内信号走通采样、传输和解码。

**测试边界**　二进制串口实测 ADC 在 100 kSPS 下连续 5 秒收齐 500,000 点，板载网页在 500 kSPS 下采集 10 ms 收齐 5,000 点。250–500 kSPS 延长采集时间后可能丢样，控制台会显示缺失点数。4、8、16 MiB 双槽的模拟掉电测试覆盖了 210 个中断位置。8 和 16 MiB 板卡、物理断电重上电、外接 SWD 目标读写、外部信号源和采样时钟精度仍待实测。

## 目录结构

| 资源 | 用途 |
| --- | --- |
| [Web 控制台](web/index.html) · [时序页](web/timing.html) | 板载页面通过 USB 网卡自动连接，本地或在线页面通过 Web Serial 连接。 |
| [Python SDK](sdk/python/README.md) · [C++ SDK](sdk/cpp/README.md) | 在上位机程序中控制板卡、采集数据。 |
| [iodock 技能](skills/iodock/SKILL.md) · [安装与命令行用法](skills/iodock/README.md) | 让 AI 智能体或本地脚本操作板卡。 |
| [MPU-6050](demo/demo_mpu6050_iic.html) · [多路 PWM 同步](demo/demo_lvi_handle.html) | 查看六轴数据采集、曲线绘制与多路触发示例。 |
| [引脚定义](Doc/RP2040_IO.md) · [Fast-LIVO 指南](Doc/fast_livo_guide.md) | 对照引脚接线，配置校时与开机运行。 |
| [外壳底座](enclosure/io-dock-base.stl) · [亚克力上盖](enclosure/io-dock-acrylic-cover.stl) | STL 模型，底座 61 × 41 × 12 mm，上盖 62 × 41 × 3 mm。 |
| [工具版 UF2](firmware/io_dock-tools-0.3.0-beta.3.uf2) · [所有固件](firmware/) | 下载 UF2 文件。 |
| [GitHub Pages 部署](.github/workflows/pages.yml) | 从 `web/` 发布网页控制台和演示视频。 |
