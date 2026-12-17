# PC 控制协议设计(Host Protocol)

工具版 v1.3.0 的能力发现、USB 网卡、逻辑分析仪、MicroPython、CMSIS-DAP v2、模拟采集、独立脉冲、板载文件与脱机测试见[第 12 节](#12-工具版扩展)。串口上可用 `PING` 确认版本，`INFO` 查询能力。

> **标准固件 0.1.4 实现补充（2026-09-06）**：文本与二进制版本号统一；请求参数严格校验。
> ADC 连续采样为 FIFO 中断加软件缓冲（1～500 kSPS 请求范围），最高采样率不等同 USB 无损吞吐。
> 采样期间其他 ADC 读取返回 `E_BUSY`；序列或采样期间 Flash 保存/加载/清除返回 `E_BUSY`。
> 标准版配置布局版本 2 不加载旧布局。工具版实测范围见[工作台验证记录](Guide.md#v132-验证记录)。

新增事件（原有事件格式保持兼容）：

| 文本事件 | 二进制 EVT OP | 载荷 |
| --- | --- | --- |
| `EVT ADC_OVERRUN ADCx N` | `0x66` | `[ch:u8][lost_at_least:u32]`，丢样数下界；硬件 FIFO 溢出时无法精确计数 |
| `EVT TX_OVERRUN N` | `0x07` | `[dropped_writes:u32]`，USB 发送队列过载后整块丢弃次数 |
| `EVT SEQ_ERROR name E_xxx` | `0x78` | `[error:u8][name_len:u8][name]`，驱动执行失败，中止后续步骤 |

二进制 `DATA_END` 的 `0x62` 载荷为实际交给发送通道的样本数 `u32`。发生 `TX_OVERRUN` 时接收数量可能更少。
`SEQ_DONE` 表示正常完成或主动停止；驱动失败改发 `SEQ_ERROR`。
SPI LSB 由软件实现；9～16 位模式按小端两字节一个字传输，拒绝奇数字节数量。

## 1. 概述

板卡以 RP2040 为主控,通过 USB 与 PC 通信。PC 端将板卡识别为一个**虚拟串口**(USB CDC-ACM),Windows/macOS/Linux 均免驱动。

设计目标:

- 不需要专业知识,用任意串口终端即可控制;
- 命令人类可读、可脚本化、可自动化测试;
- 覆盖板卡全部外设的配置、控制、读取与连续数据采集;
- 支持异步事件上报(IO 变化、ADC 阈值、UART 数据、序列完成),便于实时应用;
- 基础外设可使用文本行协议和[二进制协议](#11-二进制协议高速模式)。工具版扩展以第 12 节的文本命令为准。

## 2. 物理与链路层

| 项目 | 值 |
| --- | --- |
| USB 标准 | USB 1.1 Full-Speed,12 Mbps |
| 设备类 | CDC-ACM 虚拟串口。工具版同时提供 CDC-NCM 网卡和 CMSIS-DAP v2 接口 |
| 系统识别 | Windows:`COMx`;macOS/Linux:`/dev/ttyACM*` |
| 驱动 | 系统内置,免安装 |
| 推荐串口设置 | 115200 8N1(USB CDC 下波特率仅作记录,不影响实际速率) |

> 高速采集受采样率、USB 回传速度和主机读取速度共同限制。工具版的分帧、缓存和实测数据见第 11.7 节。

## 3. 帧格式(文本行协议)

- 每条命令一行,以 `\n` 或 `\r\n` 结尾;板卡返回一行(或多行)响应;
- 命令与参数以空白分隔;**参数内不允许裸空格**——需要携带任意字节时用 `TXT:` / `HEX:` 前缀(见 4.4、第 6 节);
- 命令名不区分大小写;参数中通道名、`ON/OFF`、`HIGH/LOW` 等关键字不区分大小写;
- 单行最大长度 512 字节,超长丢弃并回 `ERR <CMD> E_LONG`;
- 空行忽略;`#` 开头为注释行。

通用形式:`<CMD> <ARG1> <ARG2> ...`

> 本节描述的是**文本模式**帧格式。板卡默认运行在文本模式;二进制(高速)模式的帧格式与命令集见 [第 11 节](#11-二进制协议高速模式)。

## 4. 响应与事件

### 4.1 成功响应

```
OK <CMD> <payload>
```

### 4.2 错误响应

```
ERR <CMD> <ERRCODE> <message>
```

### 4.3 异步事件(板卡主动上报)

```
EVT <NAME> <payload>
```

### 4.4 数据流

连续采样/透传数据使用独立 TAG 行,便于上位机区分命令响应与流数据:

```
DATA <STREAM> <payload>
DATA_END <STREAM>
```

凡需要携带任意字节的 payload,一律用 **HEX 编码**(16 进制字节对),避免与行结束符、控制字符冲突。例如 UART 收到的原始字节以 `HEX:0A0D01FF` 形式上报。

## 5. 错误码表

| 码 | 含义 |
| --- | --- |
| `E_BADCMD` | 未知命令 |
| `E_PARAM` | 参数数量或格式错误 |
| `E_NOTFOUND` | 通道/对象不存在 |
| `E_RANGE` | 数值超出范围 |
| `E_CFG` | 未配置或配置冲突 |
| `E_BUSY` | 上一条异步操作仍在进行 |
| `E_TIMEOUT` | 总线操作超时(如 I2C/SPI 无应答) |
| `E_NACK` | I2C 从机无应答(收到 NACK) |
| `E_OVERRUN` | 缓冲溢出 / 采样丢失 |
| `E_IO` | 硬件错误 |
| `E_LONG` | 命令行过长 |
| `E_DENIED` | 当前状态不允许该操作 |

## 6. 命令集

通道命名与引脚映射见 `Doc/RP2040_IO.md`。通道别名:IO1~IO6、PWM1~PWM4、USART1/USART2、IIC0、SPI0、ADC0~ADC2。

### 6.1 系统

| 命令 | 说明 | 响应示例 |
| --- | --- | --- |
| `HELP` | 列出全部命令与用法 | `OK HELP`(后跟命令列表) |
| `INFO` | 板卡与固件信息(多行) | `OK INFO` + 键值行 |
| `PING` | 在线检查 | `OK PING PONG 1.3.0` |
| `SAVE` | 保存外设配置与动作序列 | `OK SAVE PWM/IO/UART/I2C/SPI/SEQ saved` |
| `LOAD` | 恢复已保存配置 | `OK LOAD config loaded` |
| `CFG CLEAR` | 清除已保存配置 | `OK CFG CLEAR` |
| `SYNC <host_us>` | **时间同步(单向)**:主机发送自身时间,从机记录本地接收时刻并设 `offset=host_us-local`,返回偏移 | `OK SYNC offset=.. local=.. synced=..` |
| `TIME` | 查询本地/偏移/同步后时间 | `OK TIME local=.. offset=.. synced=..` |
| `RESET` | 软复位板卡 | `OK RESET` |
| `BOOTLOADER` | 进入 UF2 下载模式(USB 枚举为存储盘) | `OK BOOTLOADER` |
| `LED <ON\|OFF>` | 板载控制通道指示灯 | `OK LED` |

`INFO` 响应示例（省略扩展字段）。每行可有多个以空格分隔的键值对。

```
OK INFO
 board=IO-Dock
 mcu=RP2040
 fw=1.3.0
 uid=<16位HEX序列号>
 clk=125000000
 io=6 pwm=4 uart=2 i2c=1 spi=1 adc=3
END
```

### 6.2 IO(6 路)

| 命令 | 说明 |
| --- | --- |
| `IO CFG <IOx> <IN\|OUT> [PULLUP\|PULLDOWN\|FLOAT]` | 配置方向与输入上下拉。示例:`IO CFG IO1 IN PULLUP` |
| `IO WRITE <IOx> <HIGH\|LOW>` | 输出电平 |
| `IO READ <IOx>` | 读输入电平 |
| `IO READALL` | 读全部 6 路,每路一行 |
| `IO TOGGLE <IOx>` | 翻转输出 |
| `IO PULSE <IOx> <HIGH\|LOW> <ms>` | 输出指定宽度的脉冲(非阻塞,先置电平,到时还原) |
| `IO EVENT <IOx> <ON\|OFF> [RISING\|FALLING\|CHANGE]` | 使能/关闭输入变化事件上报 |

响应示例:

```
> IO READ IO1
OK IO READ IO1 HIGH
> IO READALL
OK IO READALL
 IO1 HIGH IO2 LOW IO3 LOW IO4 HIGH IO5 HIGH IO6 LOW
END
```

事件(输入变化时上报):

```
EVT GPIO IO1 LOW
EVT GPIO IO3 HIGH
```

实现备注:RP2040 每路 GPIO 均可产生中断(RISING/FALLING/CHANGE);电平触发(RISING/FALLING)对应边沿中断,`CHANGE` 为双边沿。事件带 50ms 消抖,防抖时间作为固件可配置参数(后续可加 `IO DEBOUNCE <IOx> <ms>`)。

### 6.3 PWM(4 路)

| 命令 | 说明 |
| --- | --- |
| `PWM CFG <PWMx> <freq_Hz> <duty>` | 按当前启停状态更新频率与占空比。`duty` 取 0–100 表示百分比，`#N` 表示 16 位原始值。125 MHz 时钟下，1–7 Hz 可用工具版 v1.0.0 的 `GEN START` 调整脉宽，或用 `PWM TICK` 输出 50% 方波 |
| `PWM FREQ <PWMx> <freq_Hz>` | 修改频率(运行中生效) |
| `PWM DUTY <PWMx> <duty>` | 修改占空比(运行中生效) |
| `PWM START <PWMx>` | 启动输出 |
| `PWM STOP <PWMx>` | 停止该路输出并拉低引脚，同时取消同片 TICK |
| `PWM SWEEP <PWMx> <from_duty> <to_duty> <step_ms> [repeat]` | 渐变:从起始占空比按步进间隔扫到目标,`repeat` 为重复次数(0=无限) |
| `PWM READ <PWMx>` | 查询频率、占空比、极性和运行状态。低频 TICK 运行时，频率字段返回分频前的硬件基频 |
| `PWM SYNC <PWMx>,<PWMx>,...` | 同步重启列出的通道:停止 → 对齐计数器初值 → 经全局使能 `PWM_EN` 同时启动,此后相位锁定。各通道须同频,否则 `E_CFG` |
| `PWM PHASE <PWMx> <ref> <deg>` | 设置 `PWMx` 相对 `ref` 的相位偏移(0~360°),自动按当前频率换算为计数器 ticks、写入初值并重新同步两者。要求同频;同片 A/B(本板 PWM2/PWM3)不支持任意相位,仅 0°/180° |
| `PWM PHADJ <PWMx> <delta>` | 运行中在线微调相位,`delta` 为计数器 ticks(可负),1 tick = 360/(TOP+1) 度。要求该片分频器 > 1,否则 `E_DENIED` |
| `PWM POL <PWMx> <NORMAL\|INVERT>` | 输出极性;`INVERT` 等效把该通道相位翻转 180° |
| `PWM TICK <PWMx> <freq> \| OFF` | 启动方波并按周期上报 `EVT PWM_TICK <计数>`。`freq` 为 1–1000 Hz，固定 50% 占空比。全板共用一路 TICK，`PWM TICK OFF` 关闭回调并恢复基频输出 |

例如，工具版 v1.0.0 可用 `GEN START 4 1000000 250000 0 0` 在 PWM3 输出 1 Hz、25% 脉冲，以 `GEN STOP 4` 停止。命令范围和资源约束见第 12.7 节。

使用兼容的 TICK 模式在 PWM3（GPIO9）输出 1 Hz 方波时，先停止共用计数器的 PWM2，再发 `PWM TICK PWM3 1`。固件以 10 Hz 基频分频，每秒回调一次。要停止方波，发送 `PWM STOP PWM3`。切换通道前先停止原通道，避免原引脚继续输出基频。

示例:

```
> PWM CFG PWM1 1000 50
OK PWM CFG PWM1 1000Hz 50%
> PWM START PWM1
OK PWM START
> PWM SWEEP PWM1 0 100 10 0
OK PWM SWEEP
> PWM CFG PWM2 1000 50
OK PWM CFG PWM2 1000Hz 50%
> PWM PHASE PWM2 PWM1 90
OK PWM PHASE PWM2 90deg (ref PWM1)
```

实现备注:RP2040 PWM 为 8 片 × 2 通道,16 位计数器 + 8.4 分频。本板 4 路:PWM1=GPIO7(片3B)、PWM2=GPIO8(片4A)、PWM3=GPIO9(片4B)、PWM4=GPIO10(片5A)。**注意 PWM2 与 PWM3 同属片 4**:共享计数器,频率必须相同、相位天然对齐(不可任意移相,仅可经极性反转取 180°);PWM1/PWM4 各自独立片。频率范围约 7.5Hz~62.5MHz(clk_sys=125MHz),占空比 16 位精度。`PWM SWEEP` 由定时器逐步写 CC 寄存器实现,步进期间 CPU 开销低。

**相位控制(跨片)**:`PWM SYNC` 经全局使能寄存器 `PWM_EN` 同时启动多片进入 lockstep,相位由各片计数器初值决定(写 `CH_CTR` 设初值);`PWM PHASE` 完成换算 + 写初值 + 重新同步;`PWM PHADJ` 在运行中用 `CSR_PH_ADV`/`CSR_PH_RET` 按计数在线推进/后退(每写一次恰好 1 个计数,要求分频器 > 1)。所有片共用 clk_sys,相位一旦建立即稳定不漂移。

### 6.4 UART(2 路)

| 命令 | 说明 |
| --- | --- |
| `UART CFG <USARTx> <baud> [databits] [parity] [stopbits]` | 配置。`parity`:N/O/E;`databits` 5~8;`stopbits` 1/2。示例:`UART CFG USART1 9600 8 N 1` |
| `UART TX <USARTx> <TXT:...\|HEX:...>` | 发送。文本或十六进制 |
| `UART RX <USARTx> [n]` | 读取接收缓冲(最多 n 字节,默认全部),以 `HEX:` 返回 |
| `UART FLUSH <USARTx>` | 清空接收缓冲 |
| `UART STREAM <USARTx> <ON\|OFF>` | 打开/关闭接收透传:打开后收到数据实时以 `EVT UART_RX` 上报 |
| `UART STAT <USARTx>` | 查询缓冲字节数、错误计数 |

示例:

```
> UART TX USART1 TXT:Hello
OK UART TX USART1 5
> UART RX USART1
OK UART RX USART1 HEX:48656C6C6F
> UART STREAM USART1 ON
OK UART STREAM USART1 ON
```

透传事件:

```
EVT UART_RX USART1 HEX:0A0D41
```

实现备注:RP2040 集成 PL011 UART,硬件 32 字节 TX/RX FIFO;固件用中断 + 软件环形缓冲,流控命令 UART/CTS 本板未引出。最大波特率 UARTCLK/16 ≈ 7.8Mbps(clk_sys=125MHz)。透传时若 USB 拥塞,固件以 `E_OVERRUN` 事件提示丢包:`EVT UART_OVERRUN USART1 <丢弃字节数>`。

### 6.5 I2C(1 路)

所有 `addr`、`reg`、`data` 均为十六进制(不带 `0x` 或带均可)。

| 命令 | 说明 |
| --- | --- |
| `I2C CFG <rate>` | 设置速率,`rate` 为 100 / 400 / 1000(kHz) |
| `I2C SCAN` | 扫描总线,列出应答的 7 位地址 |
| `I2C RECOVER` | 工具版 v1.0.0。释放 SDA 和 SCL，按需产生最多 9 个开漏恢复时钟并尝试发送 STOP，随后恢复原速率。成功返回 `OK I2C RECOVER pulses=N`，线路持续被拉低则返回 `E_IO`。 |
| `I2C WRITE <addr> <reg> <data...>` | 写寄存器地址后跟数据字节(寄存器寻址) |
| `I2C WRONLY <addr> <data...>` | 无寄存器地址直写 |
| `I2C READ <addr> <reg> <n>` | 写寄存器地址后读 n 字节 |
| `I2C RONLY <addr> <n>` | 无寄存器地址直读 n 字节 |
| `I2C WR <addr> <reg> <n>` | 先写后读(同 READ,保留接口以明确语义) |

示例:

```
> I2C CFG 400
OK I2C CFG 400kHz
> I2C SCAN
OK I2C SCAN
 0x3C 0x50 0x68
END
> I2C READ 0x3C 0x00 4
OK I2C READ HEX:01234567
> I2C WRITE 0x50 0x01 0AA 0BB
OK I2C WRITE
```

无应答或超时:

```
ERR I2C WRITE E_NACK addr=0x3C
```

实现备注:RP2040 I2C0 支持标准/快速/快速+(100k/400k/1M),16 级收发缓冲,含 DMA。板载上拉,长总线建议外接上拉。地址统一用 7 位格式。固件需处理 NACK、时钟拉伸超时,并支持重启条件(restart)。

### 6.6 SPI(1 路)

| 命令 | 说明 |
| --- | --- |
| `SPI CFG <baud> [mode] [bitorder] [bits]` | 配置。`mode` 0~3(CPOL/CPHA);`bitorder` MSB/LSB;`bits` 4~16。示例:`SPI CFG 1000000 0 MSB 8` |
| `SPI XFR <HEX:...>` | 全双工传输:同时发送并接收,返回收到的数据 |
| `SPI WRITE <HEX:...>` | 只发送(丢弃接收) |
| `SPI READ <n>` | 只接收 n 字节(发送 0x00) |
| `SPI CS <AUTO\|HIGH\|LOW>` | CS 控制:`AUTO` 传输期间自动拉低;手动模式可显式拉高/拉低 |

示例:

```
> SPI XFR HEX:DEADBEEF
OK SPI XFR HEX:00000000
> SPI CS LOW
OK SPI CS LOW
```

实现备注:RP2040 SPI0 为 PL022 SSP,主模式最高约 clk_peri/2(66.5MHz@133MHz)。本板 CS 使用 GPIO6 软件控制。模式位序等见 PL022 协议。全双工 XFR 一次传输长度上限受 USB 行缓冲(512B)约束,大块数据可分多次。

### 6.7 ADC(3 路 + 温度)

| 命令 | 说明 |
| --- | --- |
| `ADC READ <ADCx>` | 单次读取,返回原始 12 位值 + 电压(mV) |
| `ADC READALL` | 读取全部 3 路 |
| `ADC SAMPLE <ADCx> <rate_Hz> <ms>` | 采样率 1000–500000 Hz，时长必填，取值 1–1000000 ms。以 `DATA ADCx` 上报样本，结束时发送 `DATA_END ADCx` |
| `ADC SAMPLE <ADCx> <rate_Hz> <ms> BUFFER` | 支持 `adc_buffer` 时先在板端缓存，采完再回传，最多 50,000 点。参见第 12.6 节。 |
| `ADC SAMPLE <ADCx> STOP` | 提前结束该路采样。高速采样时请检查 `EVT ADC_OVERRUN` 以及实际收到的点数 |
| `ADC TEMP` | 读取片上温度传感器(ADC 通道 4) |
| `ADC THRESH <ADCx> <low_mV> <high_mV> <ON\|OFF>` | 阈值事件。采样值跨出 [low,high] 时上报;`0 0` 表示仅用单侧 |

示例:

```
> ADC READ ADC0
OK ADC READ ADC0 2048 1650mV
> ADC SAMPLE ADC0 1000 100
OK ADC SAMPLE
DATA ADC0 2048,2050,2047,2051,2049,...
DATA ADC0 ...
DATA_END ADC0
> ADC TEMP
OK ADC TEMP 27.3C
```

阈值事件:

```
EVT ADC_THRESH ADC0 ABOVE 1700mV
EVT ADC_THRESH ADC0 BELOW 1600mV
```

实现备注:RP2040 ADC 为 12 位、500ksps(独立 48MHz 时钟)、8 级 FIFO + 可编程定速器,支持 round-robin 多通道。`DATA` 行每次打包若干样本(如 32 个)用逗号分隔的原始 12 位值;上位机自行换算电压:`mV = raw × 3300 / 4095`(参考 IOVDD≈3.3V)。温度换算公式:`T = 27 − (V − 0.706) / 0.001721`,V 为通道 4 电压。

### 6.8 组合时序动作(SEQ)

一个**序列**是一组按时序执行的操作。序列定义后存入固件 RAM,可重复执行。

**序列语法**

```
SEQ DEF <name> "<step>;<step>;..."
```

每条 `step` 的通用形式:`<操作> [@绝对毫秒] | [+相对毫秒]`,缺省为紧随上一步(相对 +0)。操作类型:

| 操作 | 说明 |
| --- | --- |
| `IO <IOx> <HIGH\|LOW>` | 置 IO 电平 |
| `PULSE <IOx> <HIGH\|LOW> <ms>` | IO 脉冲(置电平、延时、还原) |
| `PWM <PWMx> <duty>` | 设置 PWM 占空比 |
| `SWEEP <PWMx> <from> <to> <step_ms>` | PWM 渐变 |
| `TX <USARTx> <TXT:..\|HEX:..>` | UART 发送 |
| `SAMPLE <ADCx> <rate_Hz> <ms>` | ADC 采样(数据流正常上报) |
| `WAIT <ms>` | 等待 |

**序列命令**

| 命令 | 说明 |
| --- | --- |
| `SEQ DEF <name> "<steps>"` | 定义/覆盖序列 |
| `SEQ LIST` | 列出已定义序列 |
| `SEQ SHOW <name>` | 打印序列内容 |
| `SEQ RUN <name> [n]` | 执行,`n` 为循环次数(0=无限),默认 1 |
| `SEQ STOP` | 停止当前序列 |
| `SEQ STAT` | 查询执行状态(空闲/运行/剩余次数/当前步骤) |
| `SEQ DEL <name>` | 删除序列 |

示例:

```
# 上电时序:IO1 拉高→50ms 后 PWM1 50%→500ms 后同步还原
> SEQ DEF boot_seq "IO IO1 HIGH@0; WAIT 50; PWM PWM1 50@50; WAIT 500; IO IO1 LOW@550; PWM PWM1 0@550"
OK SEQ DEF boot_seq
> SEQ RUN boot_seq
OK SEQ RUN boot_seq
```

序列执行完成上报:

```
EVT SEQ_DONE boot_seq
```

实现备注:时序由 RP2040 双核中的辅助核 + 定时器驱动,主核仍可处理其余命令。执行中的序列若被新 `SEQ RUN` 覆盖,先停止再启动。

### 6.9 扩展与预留

- `PIN REASSIGN <IOx> <FUNC>`(预留):将某路 IO 重映射到 PIO 自定义协议(如 WS2812、1-Wire、软串口、DHT),需固件按 PIO 程序注入;
- `GPIO <n> <...>`(预留):直控 GPIO20~25 的底层命令,供调试/高级用户使用;
- 二进制高速模式:已设计完成,见 [第 11 节](#11-二进制协议高速模式)。

## 7. 快速上手示例

使用工具版 v1.3.0 读取单点电压，并在 PWM1 输出三次 1 Hz、25% 占空比脉冲。`>` 后为发送的命令，读数随接线变化。

```text
> PING
OK PING PONG 1.3.0
> ADC READ ADC0
OK ADC READ ADC0 2048 1650mV
> GEN START 1 1000000 250000 3 0
OK GEN START
> GEN STAT 1
OK GEN STAT mask=1 ch=1 period=1000000 width=250000 count=3 sent=0 level=1 invert=0 late=8 missed=0
```

## 8. 上位机使用建议

**Python + pyserial 最小示例:**

```python
import serial

with serial.Serial('COM3', 115200, timeout=1, write_timeout=1) as port:
    for command in ('PING', 'ADC READ ADC0'):
        port.write((command + '\n').encode('ascii'))
        while True:
            line = port.readline()
            if not line.endswith(b'\n'):
                raise TimeoutError(command)
            print(line.decode().strip())
            if line.startswith((b'OK ', b'ERR ')):
                break
```

以上示例以单行响应为例。`INFO` 等多行命令需继续读到 `END`。上位机应按前缀分别处理响应、事件、数据和结束标记。可参考 [Python SDK](../sdk/python/README.md) 和 [C++ SDK](../sdk/cpp/README.md)。

## 9. 性能与设计边界

- 文本请求含换行最多 512 字节。大块传输可拆分请求或按第 11 节切换二进制模式。
- ADC 连续采样和 UART 透传需及时读取。采样后核对接收点数以及 `ADC_OVERRUN`、`TX_OVERRUN` 事件。
- `SAVE` 写入板卡配置，`LOAD` 恢复配置，`CFG CLEAR` 清除保存的配置。MicroPython 的 `PY SAVE` 和 `PY CLEAR` 单独管理脚本。

## 10. 兼容性

发送工具版扩展命令前检查 `INFO` 中相应能力。对旧固件支持的单路低频方波可使用 `PWM TICK`。二进制缓存采集从工具版 v1.0.0 开始提供，早期仅支持文本缓存的版本可使用 `ADC SAMPLE … BUFFER`。

---

## 11. 二进制协议(高速模式)

> 二进制帧适用于 USB 串口上的自动化和大块传输。`GEN`、`DAP`、`PY`、`LA`、`SCOPE`、`BENCH` 与 `I2C RECOVER` 使用文本命令。

### 11.1 与文本模式的关系

| | 文本模式 | 二进制模式 |
| --- | --- | --- |
| 适用对象 | 开发者 / 交互调试 | 自动化 / 高性能程序 |
| 帧 | 一行 ASCII 命令 | 二进制帧(SOF + LEN + CRC) |
| 数据 | HEX 文本,人可读 | 原始字节,紧凑 |
| 吞吐 | 受行缓冲与解析开销限制 | 大帧 + 原生解析,更接近 USB 上限 |
| 上手成本 | 低 | 中(需参考本节) |

**模式切换**:上电默认**文本模式**。发送文本命令 `BIN ENTER` 进入二进制模式——固件先回 `OK BIN`(文本),随后切换到二进制帧。在二进制模式下用系统命令 `MODE_EXIT`(0x0F)返回文本模式(先回二进制 RESP 再切换)。复位(RESET / 文本 `RESET`)回到文本模式。

> `BIN ENTER` 前请停止独立脉冲和运行中的脚本。结束时发送 `MODE_EXIT` 并读完确认帧。重新打开串口时，若板卡仍处于二进制模式，可先发二进制 `PING` 确认再退出。

### 11.2 帧格式

```
 偏移  大小  字段
 ──────────────────────────────────────────────
 0     1     SOF  = 0xCB,固定帧起始标记
 1     1     TYPE 帧类型(见 11.3)
 2     1     OP   操作码(命令编号;流/事件中为流标识)
 3     1     FLAGS 固定为 0，工具版 v1.0.0 收到非零标志会返回 E_PARAM
 4-5   2     LEN  载荷长度,u16 小端(最大 65535;默认上限 4096)
 6-7   2     SEQ  请求序号,u16 小端;响应原样回显;事件/流=0
 8..    LEN   PAYLOAD(载荷,小端编码)
 ..+LEN  2   CRC16-CCITT(0x1021,初值 0xFFFF),对偏移 0~(7+LEN) 全部字节计算,小端存放
```

- 最大载荷为 4,096 字节。超长传输请拆成多次请求。
- **重同步**:USB 传输可靠、帧为长度定界,无需转义。若主机丢步,扫描 `0xCB` 后再按 LEN + CRC 校验,不合法则跳过一字节继续找。

### 11.3 帧类型(TYPE)

| 值 | 名称 | 方向 | 说明 |
| --- | --- | --- | --- |
| 0x01 | CMD | 主机→固件 | 命令请求 |
| 0x02 | RESP | 固件→主机 | 成功响应(与请求同 OP/SEQ) |
| 0x03 | ERR | 固件→主机 | 错误响应(与请求同 OP/SEQ) |
| 0x04 | EVT | 固件→主机 | 异步事件 |
| 0x05 | DATA | 固件→主机 | 数据流帧 |
| 0x06 | DATA_END | 固件→主机 | 数据流结束 |

### 11.4 错误响应载荷

```
[code:u8][msg_len:u8][msg:msg_len]
```

`code` 对应第 5 节错误码表(0 起编号):E_BADCMD=0, E_PARAM=1, E_NOTFOUND=2, E_RANGE=3, E_CFG=4, E_BUSY=5, E_TIMEOUT=6, E_NACK=7, E_OVERRUN=8, E_IO=9, E_LONG=10, E_DENIED=11。

### 11.5 通道与枚举编码

- 通道以 u8 索引表示:IO1~IO6 → 0~5;PWM1~PWM4 → 0~3;USART1/2 → 0/1;ADC0~2 → 0~2。
- 电平:HIGH=1, LOW=0;方向:OUT=0, IN=1;上拉:FLOAT=0, PULLUP=1, PULLDOWN=2;校验:PARITY_NONE=0, ODD=1, EVEN=2。
- 数值一律**小端**。频率/波特率为 u32(Hz);占空比为 u16(0~65535 原始值,不用百分比);时间 ms 为 u16/u32。
- 二进制数据直接原样传输,**无需 HEX 编码**。

### 11.6 命令与载荷规格

#### 系统(0x00~0x0F)

| OP | 命令 | 请求载荷 | 响应载荷 |
| --- | --- | --- | --- |
| 0x00 | PING | - | `[magic:u8=0x4F][fw:u8 u8 u8]` |
| 0x01 | INFO | - | 键值对,见下 |
| 0x02 | RESET | - | `[]`(随后复位) |
| 0x03 | BOOTLOADER | - | `[]`(随后进 UF2) |
| 0x0C | SYNC | `[host_us:u64]` | `[local:u64][offset:i64][synced:u64]`(时间同步) |
| 0x0D | TIME | - | `[local:u64][offset:i64][synced:u64]` |
| 0x04 | LED | `[on:u8]` | `[]` |
| 0x0F | MODE_EXIT | - | `[]`(随后切回文本模式) |

INFO 响应载荷为一系列 `[tag_len:u8][tag][val_len:u8][val]`，以 `tag_len=0` 结束。工具版 v1.0.0 增加 `adc_buffer`，取值为十进制字符串 `50000`，表示 `0x67` 的单次缓存点数上限。

#### IO(0x10~0x1F)

| OP | 命令 | 请求载荷 | 响应载荷 |
| --- | --- | --- | --- |
| 0x10 | IO_CFG | `[ch][dir][pull]` | `[]` |
| 0x11 | IO_WRITE | `[ch][level]` | `[]` |
| 0x12 | IO_READ | `[ch]` | `[ch][level]` |
| 0x13 | IO_READALL | - | `[levels:u8]`(bit0=IO1..bit5=IO6,1=HIGH) |
| 0x14 | IO_TOGGLE | `[ch]` | `[]` |
| 0x15 | IO_PULSE | `[ch][level][ms:u16]` | `[]` |
| 0x16 | IO_EVENT | `[ch][mode:u8]`(0=OFF,1=RISING,2=FALLING,3=CHANGE) | `[]` |

IO 事件:`TYPE=EVT, OP=0x16, [ch][level]`。

#### PWM(0x20~0x2F)

| OP | 命令 | 请求载荷 | 响应载荷 |
| --- | --- | --- | --- |
| 0x20 | PWM_CFG | `[ch][freq:u32][duty:u16]` | `[]` |
| 0x21 | PWM_FREQ | `[ch][freq:u32]` | `[]` |
| 0x22 | PWM_DUTY | `[ch][duty:u16]` | `[]` |
| 0x23 | PWM_START | `[ch]` | `[]` |
| 0x24 | PWM_STOP | `[ch]` | `[]` |
| 0x25 | PWM_SWEEP | `[ch][from:u16][to:u16][step_ms:u16][repeat:u16]` | `[]` |
| 0x26 | PWM_READ | `[ch]` | `[ch][freq:u32][duty:u16][running:u8][inv:u8]` |
| 0x27 | PWM_SYNC | `[n:u8][ch × n]` | `[]`(经 `PWM_EN` 同时启动,相位锁定) |
| 0x28 | PWM_PHASE | `[ch][ref][unit:u8](0=度,1=ticks)[val:u16]` | `[]` |
| 0x29 | PWM_PHADJ | `[ch][delta:i16]`(ticks,负=后退) | `[]` |
| 0x2A | PWM_POL | `[ch][inv:u8]` | `[]` |
| 0x2B | PWM_TICK | `[ch][freq:u32]`(freq=0 关闭) | `[]`(随后每周期 `EVT` 帧 op=0x2B `[count:u32]`) |

#### UART(0x30~0x3F)

| OP | 命令 | 请求载荷 | 响应载荷 |
| --- | --- | --- | --- |
| 0x30 | UART_CFG | `[ch][baud:u32][databits:u8][parity:u8][stopbits:u8]` | `[]` |
| 0x31 | UART_TX | `[ch][len:u16][data]` | `[sent:u16]` |
| 0x32 | UART_RX | `[ch][max:u16]` | `[ch][len:u16][data]` |
| 0x33 | UART_FLUSH | `[ch]` | `[]` |
| 0x34 | UART_STREAM | `[ch][on:u8]` | `[]` |
| 0x35 | UART_STAT | `[ch]` | `[rx_len:u16][tx_len:u16][errs:u32]` |

UART 透传事件:`TYPE=EVT, OP=0x34, [ch][len:u16][data]`;溢出:`TYPE=EVT, OP=0x37, [ch][dropped:u32]`。

#### I2C(0x40~0x4F)

| OP | 命令 | 请求载荷 | 响应载荷 |
| --- | --- | --- | --- |
| 0x40 | I2C_CFG | `[rate_khz:u32]` | `[]` |
| 0x41 | I2C_SCAN | - | `[count:u8][addr...]` |
| 0x42 | I2C_WRITE | `[addr:u8][reg:u8][len:u16][data]` | `[]` |
| 0x43 | I2C_WRONLY | `[addr:u8][len:u16][data]` | `[]` |
| 0x44 | I2C_READ | `[addr:u8][reg:u8][n:u16]` | `[len:u16][data]` |
| 0x45 | I2C_RONLY | `[addr:u8][n:u16]` | `[len:u16][data]` |
| 0x46 | I2C_WR | `[addr:u8][reg:u8][n:u16]` | `[len:u16][data]` |

#### SPI(0x50~0x5F)

| OP | 命令 | 请求载荷 | 响应载荷 |
| --- | --- | --- | --- |
| 0x50 | SPI_CFG | `[baud:u32][mode:u8][bitorder:u8][bits:u8]` | `[]` |
| 0x51 | SPI_XFR | `[len:u16][tx:len]` | `[len:u16][rx:len]` |
| 0x52 | SPI_WRITE | `[len:u16][tx:len]` | `[]` |
| 0x53 | SPI_READ | `[n:u16]` | `[len:u16][rx:len]` |
| 0x54 | SPI_CS | `[mode:u8]`(0=AUTO,1=LOW,2=HIGH) | `[]` |

#### ADC(0x60~0x6F)

| OP | 命令 | 请求载荷 | 响应载荷 |
| --- | --- | --- | --- |
| 0x60 | ADC_READ | `[ch]` | `[ch][raw:u16][mv:u16]` |
| 0x61 | ADC_READALL | - | `[raw0][mv0] [raw1][mv1] [raw2][mv2]`(各 u16) |
| 0x62 | ADC_SAMPLE_START | `[ch][rate:u32][ms:u32]` | `[]`,随后 DATA 流 |
| 0x63 | ADC_SAMPLE_STOP | `[ch]` | `[]`，停止该通道的流式或缓存采集，随后接收结束标记 |
| 0x64 | ADC_TEMP | - | `[m°C:i32]`(如 27300 = 27.3°C) |
| 0x65 | ADC_THRESH | `[ch][low_mv:u16][high_mv:u16][on:u8]` | `[]` |
| 0x67 | ADC_BUFFER_START | `[ch][rate:u32][ms:u32]` | `[]`，工具版 v1.0.0 先缓存再回传，数据帧和结束帧仍用 `0x62` |

ADC 数据流:`TYPE=DATA, OP=0x62, [count:u16][raw...:u16×count]`;结束:`TYPE=DATA_END, OP=0x62, [total:u32]`。阈值事件:`TYPE=EVT, OP=0x65, [ch][dir:u8](0=BELOW,1=ABOVE)[mv:u16]`。

#### SEQ(0x70~0x7F)

| OP | 命令 | 请求载荷 | 响应载荷 |
| --- | --- | --- | --- |
| 0x70 | SEQ_DEF | `[name_len:u8][name][script_len:u16][script]` | `[]` |
| 0x71 | SEQ_LIST | - | `[count:u8][name_len:u8][name]...` |
| 0x72 | SEQ_SHOW | `[name_len:u8][name]` | `[script_len:u16][script]` |
| 0x73 | SEQ_RUN | `[name_len:u8][name][repeat:u16]` | `[]` |
| 0x74 | SEQ_STOP | - | `[]` |
| 0x75 | SEQ_STAT | - | `[state:u8][name_len:u8][name][remaining:u32][step:u32]` |
| 0x76 | SEQ_DEL | `[name_len:u8][name]` | `[]` |

序列脚本复用 6.8 节的 mini 语言(UTF-8 字节),同一定义跨模式通用。序列由**辅助核**执行,主机无需等待序列结束即可发下一条命令——"一条命令执行复杂任务"。完成事件:`TYPE=EVT, OP=0x77, [name_len:u8][name]`。

### 11.7 高速流与吞吐边界

`0x62` 边采边传，使用 8,192 点环形缓冲。`0x67` 先缓存再回传，两种请求均使用 9 字节载荷。`ch` 取 0–2，`rate` 为 1,000–500,000 Hz，`ms` 为毫秒。缓存模式下 `floor(rate × ms / 1000)` 超过 `adc_buffer` 会返回 `E_RANGE`。

以 ADC0、500 kSPS、100 ms 为例，发送 `OP=0x67` 和载荷 `00 20 A1 07 00 64 00 00 00`。收到同 OP 和 SEQ 的成功响应后，按以下顺序读取。

1. 接收 `TYPE=0x05, OP=0x62` 帧。每帧最多 128 点，载荷前两个字节表示本帧点数，之后为小端 `u16` 样本。
2. 记录 `TYPE=0x04` 事件，`0x66` 报告通道和至少丢失的点数，`0x07` 报告发送队列丢弃次数。
3. 收到 `TYPE=0x06, OP=0x62` 后，核对结束帧中的发送点数、累计接收点数和计划点数。三者应为 50,000，且无溢出。

4 MiB 实板通过 Windows USB 串口以 100 kSPS 实时采集 5 秒，收齐 500,000 点。500 kSPS 的实时流在 50、100、200 ms 窗口出现过丢样。使用 `0x67` 在 500 kSPS、100 ms 下连续三次均收齐 50,000 点。网页对应「高速 50,000 点」与「板端缓存后回传」。

### 11.8 上位机封装示例(Python)

将 `COM3` 换为板卡实际串口。在文本模式、无其他活动流时运行，读取 ADC0 后切回文本模式。

```python
import binascii
import struct
import time
import serial


def request(port, op, seq, payload=b''):
    header = struct.pack('<BBBBHH', 0xCB, 1, op, 0, len(payload), seq)
    body = header + payload
    port.write(body + struct.pack('<H', binascii.crc_hqx(body, 0xFFFF)))
    deadline = time.monotonic() + 2
    while time.monotonic() < deadline:
        header = port.read(8)
        if len(header) != 8:
            raise TimeoutError('帧头超时')
        sof, kind, cmd, flags, size, number = struct.unpack('<BBBBHH', header)
        if sof != 0xCB or flags or size > 4096:
            raise ValueError('帧头无效')
        tail = port.read(size + 2)
        if len(tail) != size + 2:
            raise TimeoutError('载荷超时')
        data = tail[:-2]
        if binascii.crc_hqx(header + data, 0xFFFF) != int.from_bytes(tail[-2:], 'little'):
            raise ValueError('CRC 错误')
        if kind in (4, 5, 6):
            continue  # 示例仅处理单次请求，流式应用应分派这些帧
        if (cmd, number) != (op, seq) or kind not in (2, 3):
            raise ValueError('响应与请求不匹配')
        if kind == 3:
            raise RuntimeError(data.hex())
        return data
    raise TimeoutError('等待响应超时')


with serial.Serial('COM3', 115200, timeout=1, write_timeout=1) as port:
    port.write(b'BIN ENTER\n')
    if port.readline().strip() != b'OK BIN':
        raise RuntimeError('请先切回文本模式并停止其他任务')
    try:
        data = request(port, 0x60, 1, bytes([0]))
        channel, raw, mv = struct.unpack('<BHH', data)
        print(f'ADC{channel} {raw} {mv} mV')
    finally:
        request(port, 0x0F, 2)
```

## IO1 WLED 灯带（固件 0.2.1）

IO1（GPIO20）可驱动 1～200 颗 24 位 WS2812 RGB 灯。灯带单独供电并与板卡共地。上电后 IO1 默认是普通 IO，模式和颜色仅保存在内存中。

| CLI（接在 iodock 后） | 串口文本命令 | 用途 |
| --- | --- | --- |
| `wled cfg N` | `IO CFG IO1 WLED N` | 配置灯数并熄灯。修改长度前先退出模式。 |
| `wled set i R G B [亮度]` | `WLED SET i R G B [亮度]` | 设置单颗颜色。索引为 0～N−1，RGB 和亮度为 0～255，省略亮度时取 255。 |
| `wled dim i 亮度` | `WLED DIM i 亮度` | 保留颜色，只改该灯亮度。 |
| `wled fill R G B [亮度]` | `WLED FILL R G B [亮度]` | 整条灯带设置同一颜色。 |
| `wled show` | `WLED SHOW` | 将编辑结果一次刷新到灯带。遇到 E_BUSY 可稍后重试。 |
| `wled stat` | `WLED STAT` | 查询灯数，0 表示普通 IO。 |
| `wled off` | `WLED OFF` | 熄灯并释放 IO1。 |

例：依次执行 `wled cfg 200`、`wled set 199 255 0 0 32`、`wled show`，最后一颗灯显示低亮度红色。启用前应结束 IO1 的脉冲、边沿监听和正在运行的序列。灯带占用 IO1 期间，普通 IO1 写操作以及 SAVE、LOAD 会返回 E_BUSY。

二进制操作码 0x90 的负载为一个灯数字节。0x91 接收恰好 3 × N 字节的 RGB 数据并直接刷新，每颗亮度取 255。0x92 为空负载，熄灯并释放 IO1。三者的成功响应负载均为空。

## 12. 工具版扩展

### 12.1 连接与能力发现

工具版 v1.3.0 提供三个 USB 功能。CDC-ACM 串口支持原文本与二进制协议，CDC-NCM 网卡提供板载网页，CMSIS-DAP v2 使用独立的 USB Bulk 接口。控制器应先发送文本 `INFO`，按空白拆分多行 `key=value`，读到 `END` 后再发送下一条命令。

```text
 flash_mib=4 dap=2 la=6 la_max=65536 py=16384 py_store=1
 fw_kib=492 reserved_kib=1720
 fs=12 test=1 history=32
 bench=1 scope=4096 la_pre=16384 py_bus=1 adc_buffer=50000
 gen=4 dap_test=1 i2c_recover=1
 net=NCM ip=192.168.77.1 dns=iodock.usb mdns=iodock.local
```

`flash_mib` 为实测外部 Flash 容量。`py` 表示脚本最大字节数，`py_store=1` 表示可持久化。识别到 4、8、16 MiB 时，配置与脚本各使用独立双槽。存储布局无法确认时，脚本可在 RAM 中执行，写入 Flash 返回 `E_DENIED`。连接旧固件时，请按 `INFO` 实际报告的能力启用功能。

工具版 v0.3.0-beta.3 在识别到支持的存储布局时增加两个可选字段。`fw_kib` 是包含网页并按擦除扇区向上取整的固件占用，`reserved_kib` 是文件库、方案、记录、脚本和配置的预留总量。剩余未分配容量为 `flash_mib × 1024 − fw_kib − reserved_kib` KiB。示例中的 4 MiB 板卡剩余 1,884 KiB。

工具版 v0.4 增加 `bench` 资源快照、`scope` 触发示波器最大点数、`la_pre` 高级数字采集最大点数、`py_bus` 脚本总线和 `adc_buffer` 板端缓存最大点数。缺少相应能力字段时应禁用对应命令。

工具版 v1.0.0 增加 `gen=4`（四路独立脉冲）、`dap_test=1`（单目标 SWD 检测和复位）、`i2c_recover=1`（I²C 总线恢复）。二进制 `INFO` 新增 `adc_buffer` 字段，对应 `0x67`。

工具版使用 DMA 将 ADC 连续采样结果写入 8,192 点环形缓冲。达到传输上限时，`EVT ADC_OVERRUN`（二进制 `0x66`）报告至少丢失的点数。主机应同时核对实际接收点数与溢出事件。

- 板卡地址为 `192.168.77.1/30`。DHCP 向电脑分配 `192.168.77.2`、掩码 `255.255.255.252`、DNS `192.168.77.1` 和后缀 `usb`，省略默认网关。
- DNS 解析 `iodock.usb`，mDNS 解析 `iodock.local`。HTTP 端口为 80，可访问 `/`、`/index.html`、`/timing.html` 和 `/licenses.txt`。
- 板载网页使用同源 WebSocket `/io`。每条请求为一个完整的 UTF-8 文本或二进制帧，内容为单条文本命令和末尾的 LF，共计至多 512 字节。响应为二进制字节流，按 LF 分行，客户端需要保留跨帧的半行并分派异步事件。`BIN ENTER` 仅可在串口使用。
- 网页控制会话为独占连接。已有控制页或 CDC 串口 DTR 有效时，新的 WebSocket 握手返回 HTTP 409。串口接管后，原网页会话断开。调试器仍可通过独立接口查询设备信息。

### 12.2 六通道逻辑分析仪

六路输入依次为 IO1–IO6（GPIO20–25），同时采样。采样期间请释放 IO1 灯带以及这六路的边沿事件和脉冲任务。

| 文本命令 | 说明 |
| --- | --- |
| `LA START <rate> <depth> <trigger> <channel> <timeout_ms>` | 请求采样率 10,000–24,000,000 Hz，深度 4–65,536 点且为 4 的倍数。触发可选 `NOW`、`RISE`、`FALL`、`HIGH`、`LOW`。通道 1–6，等待上限 10–60,000 ms。立即触发时仍需提供最后两个参数。 |
| `LA START <rate> <depth> <trigger> <channel> <timeout_ms> <pre> [arg]` | `pre` 是 0–75 的整数百分比，`NOW` 只接受 0。`SHORT_H` 或 `SHORT_L` 还需提供最大脉宽点数 `arg`，范围 1–`depth`。`MATCH` 的 `arg` 为 IO1–IO6 顺序的六位模式，`1` 高、`0` 低、`x` 忽略，至少指定一位。组合触发保留通道参数。 |
| `LA STAT` | 返回 `state`、`rate`、`samples`、采集编号 `id`、从零起算的触发点 `trigger` 和快速读取上限 `pack`。`rate` 为根据实际 PIO 分频换算的采样率，测量和导出时使用此值。状态为 `IDLE`、`WAIT`、`RUN`、`DONE`、`TIMEOUT`、`STOPPED` 或 `OVERRUN`。采集期间检测到 PIO 接收阻塞时返回 `OVERRUN`，请降低采样率后重试。 |
| `LA READ <offset> <count>` | `DONE` 后按点读取。偏移从 0 开始，每次 1–192 点，响应提供 `offset` 与 `hex`。每字节低六位从 bit 0 到 bit 5 对应 IO1–IO6。 |
| `LA PACK <offset> <count>` | `DONE` 后按点读取，每次 1–1,024 点。返回 `id`、`offset`、`crc` 和 `data`。 |
| `LA STOP` | 停止等待或采集并恢复原引脚配置。网页会话断开时，固件也会结束该会话的采集。 |

例如发送 `LA START 10000 65536 RISE 1 10000`，等待 IO1 上升沿，采集约 6.55 秒。轮询 `LA STAT`，收到 `state=DONE` 后从 `LA READ 0 192` 开始读取。采样缓存与 MicroPython 堆复用，运行脚本前请先读完波形。

`pre` 非零或使用 `SHORT_H`、`SHORT_L`、`MATCH` 时，采样率上限为 1 MHz，深度上限为 16,384 点。示例 `LA START 1000000 16384 SHORT_L 1 10000 50 10` 在完整短低脉冲结束时触发，返回 `trigger=8192`。`LA START 1000000 4096 MATCH 1 10000 25 10xxxx` 在历史样本达到 1,024 点后等待指定电平。`TIMEOUT` 或 `OVERRUN` 后重新发起采集。频率计按相邻上升沿之间的完整周期计算，抖动为最长周期减最短周期，延迟取参考通道首个上升沿至被测通道随后首个上升沿的间隔。

工具版 v0.3.0-beta.2 起，`LA STAT` 包含 `pack=1024`。`LA PACK` 每个样本对应一个 ASCII 字符，使用低六位数值直接索引 `ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/`，从 0 开始，逐点编码，无填充。`crc` 为八位十六进制 CRC-32，覆盖 `data` 字段值的 ASCII 字节，与 `zlib.crc32` 一致。每段应核对采集编号、偏移、长度与校验值。65,536 点需要 64 次 `LA PACK`。旧固件缺少 `pack` 时使用 `LA READ`。

网页在本地执行 UART、Modbus RTU、I²C、SPI、1-Wire、WS2812、NEC 红外和 PWM 分析。点击结果行可定位波形，导出的结果表用从 0 开始的样本序号，`end_exclusive` 表示结束点的下一位置。原始波形 CSV 的表头为 `time_s,IO1,IO2,IO3,IO4,IO5,IO6`，第一点时间为零，后续采样等间隔，最多 65,536 行数据。

### 12.3 MicroPython 脚本与脱机运行

`main.py` 使用 UTF-8 编码，大小 1–16,384 字节。上传校验采用标准 CRC-32，与 `zlib.crc32` 一致。每次执行创建新解释器，GC 堆为 72 KiB，日志 FIFO 为 4 KiB。

| 文本命令 | 说明 |
| --- | --- |
| `PY BEGIN <length> <crc32_hex>` | 开始一次上传，长度按 UTF-8 字节计，CRC 使用十六进制。 |
| `PY WRITE <offset> <hex>` | 从偏移 0 依次写入，每段 1–192 字节，最后一段自动触发校验。校验失败后从 `PY BEGIN` 重传。 |
| `PY RUN` / `PY STOP` | 执行已校验的 RAM 脚本，或请求停止。停止后可继续用 `PY STAT` 确认状态。 |
| `PY STAT` | 返回 `state`、RAM 脚本字节数 `size`、已保存字节数 `saved`、开机标志 `auto`、待取日志 `log` 和丢弃字节数 `dropped`。 |
| `PY LOG` | 取走最多 192 字节，返回 `offset`、`hex`。使用流式 UTF-8 解码器处理跨块字符，脚本结束后可继续读取剩余输出。 |
| `PY SAVE <0或1>` | 将 RAM 脚本保存到板卡，参数决定是否上电执行。写入新槽后校验，重复保存相同内容与标志时跳过擦写。 |
| `PY AUTO <0或1>` | 对已保存的脚本关闭或开启上电执行。开启前如有脱机测试开机任务，先发送 `TEST AUTO 0`。如有 SEQ 开机任务，请先发送 `BOOT OFF` 和 `SAVE`。 |
| `PY LOAD` / `PY READ <offset> <length>` | 将已保存脚本载入 RAM，或直接从已保存脚本读取 1–192 字节。读回结果为 `offset` 和 `hex`。 |
| `PY CLEAR` | 清除已保存脚本并关闭自启动。 |

`PY STAT` 可能报告 `IDLE`、`UPLOAD`、`READY`、`INVALID`、`RUN`、`DONE`、`STOPPED` 或 `ERROR`。脚本运行时可继续查看日志、查询状态或停止脚本。关闭网页后，板卡在供电期间继续执行。

| 板载 API | 用法 |
| --- | --- |
| `iodock.IO` | `IO(1, IO.OUT)` 可调用 `high()`、`low()`、`write(0)`、`toggle()` 和 `read()`。输入示例为 `IO(2, IO.IN, IO.PULL_UP)`。通道 1–6。 |
| `iodock.PWM` | `p = PWM(1)` 选择 PWM1。`p.start(1000, 25)` 输出 1 kHz 硬件 PWM。工具版 v1.0.0 的 `p.start(1, 25)` 与 `p.pulse(1000000, 250000)` 均输出 1 Hz、25% 独立脉冲。`p.tick(1)` 兼容单路 50% TICK，`p.stop()` 停止输出。 |
| `iodock.ADC` | 通道 0–2，`read()` 返回 12 位原始值，`voltage()` 返回按 3.3 V 参考换算的电压。 |
| `iodock.UART` | `UART(channel=1, baudrate=115200)` 选择 USART1 或 USART2，固定 8N1。`write(str_or_bytes)` 返回发送字节数，`read(n=128)` 非阻塞读取，`flush_rx()` 清空接收。 |
| `iodock.I2C` | `I2C(khz=400)` 可选 100、400 或 1000。`scan()` 返回地址列表，`read(addr, n=1, reg=None)`、`write(addr, data, reg=None)` 支持 0x08–0x77 地址和可选单字节寄存器。 |
| `iodock.SPI` | `SPI(baudrate=1000000, mode=0, msb=True)` 支持模式 0–3 和 8 位传输。`transfer(data)` 返回同长度的接收字节。 |
| `iodock.temperature()` | 返回 RP2040 片上温度，单位为 °C。 |
| `time` | 提供 `sleep()`、`sleep_ms()`、`ticks_ms()`。 |

`start(freq, duty)` 在 0.01 Hz 至低于 8 Hz 时使用独立脉冲。`pulse(period_us, width_us)` 直接指定周期和有效脉宽，范围见第 12.7 节。脚本运行期间断开控制连接，输出继续。脚本正常结束、出错或被停止时，独立脉冲自动释放。

脚本单次总线传输上限 128 字节，读取和交换返回 `bytes`。脚本运行时，主机对 UART 的配置与收发及 I²C、SPI 命令会收到 `E_BUSY`。UART 透传和自主时序占用的通道也会拒绝脚本访问。

### 12.4 CMSIS-DAP v2 与资源占用

调试器通过 USB Bulk 接口 4 交换 CMSIS-DAP v2 数据，包长上限 64 字节，同时处理一个请求。使用 SWD 模式，目标板独立供电，双方地线相连。IO4 为可选开漏 nRESET，IO5 为 SWCLK，IO6 为 SWDIO，信号电平为 3.3 V。

- `DAP STAT` 返回 `state=IDLE`、`SWD` 或 `BUSY`，以及累计处理的请求数 `packets` 和引脚映射。`transfer` 给出会话中最近一次传输状态，0 表示暂无结果，1 成功，2 等待，4 故障，7 无应答。
- `DAP TEST` 在 IDE 释放探针后，以 100、50、10 kHz 依次尝试读取单目标 SWD DPIDR。响应中的 `valid=1` 表示 ID 有效，`id` 为 DPIDR，`hz` 和 `ack` 为最后一次尝试的时钟和应答。收到 `OK DAP TEST valid=0 id=0x00000000 hz=10000 ack=7` 时请检查目标供电、共地和接线。
- `DAP RESET` 通过 IO4 向目标 nRESET 输出复位脉冲。检测和复位结束后自动释放调试引脚。IDE 持有探针时两条命令均返回 `E_BUSY`。
- `DAP OFF` 用于调试软件异常退出后释放引脚。正常调试结束时，调试器通过 `DAP_Disconnect` 释放资源。
- SWD、逻辑采集、MicroPython 和动作序列互斥。发生冲突时命令返回 `E_BUSY`。Flash 写入前还需停止连续 ADC 采样与自主时序并释放灯带。

### 12.5 工作台资源快照

`BENCH STAT` 返回一行 `OK BENCH STAT` 和空格分隔的字段，位掩码为十进制，最低位对应第一路。读取快照保留串口接收缓冲中的数据。

| 字段 | 含义 |
| --- | --- |
| `uptime`、`owner`、`seq` | 启动秒数、当前工具 `IDLE` / `LA` / `SWD` / `PY` / `TEST`、动作序列运行标志 |
| `inputs`、`levels`、`events`、`pulses`、`leds` | IO1–6 输入方向、高电平、边沿事件、活动脉冲掩码，以及灯带灯数 |
| `pwm`、`timing`、`hz` | 运行及自主时序占用掩码、四路逗号分隔频率。低频 TICK 给出输出频率 |
| `gen` | 独立脉冲活动掩码，低四位对应 PWM1–4。使用 `GEN STAT` 查询各路的实际周期、脉宽和计数 |
| `uart`、`rx`、`stream`、`nmea` | 两路波特率、待收字节数、透传掩码、时序使用的串口号，0 表示空闲 |
| `i2c`、`spi`、`adc`、`scope` | I²C 速率（kHz）、SPI 设定速率（Hz）、ADC 通道（空闲为 −1）、示波器活动标志 |

### 12.6 模拟波形与板端缓存

| 文本命令 | 说明 |
| --- | --- |
| `SCOPE START <ch> <rate> <depth> <kind> <mv> <pre> <timeout_ms>` | `ch` 取 0–2，采样率 1,000–500,000 Hz，深度 16–4,096 点。`kind` 取 `NOW`、`RISE` 或 `FALL`。阈值 0–3,300 mV，预触发 0–75%，立即触发时填 0。等待 10–60,000 ms。响应给出采集编号 `id`。 |
| `SCOPE STAT` | 返回 `state`、`id`、`channel`、`rate`、`samples` 和从零起算的 `trigger`。状态与 `LA STAT` 相同。 |
| `SCOPE READ <id> <offset> <count>` | 等待同一编号的 `DONE` 后读取，偏移以点计，每次 1–96 点。返回 `offset` 与 `hex`，每点为小端 uint16，原始值 0–4,095。编号过期返回 `E_CFG`。 |
| `SCOPE STOP` | 结束等待或采集，释放 ADC。断开网页或关闭串口 DTR 也会终止活动采集。 |
| `ADC SAMPLE ADC0 <rate> <ms> BUFFER` | 可选 ADC0–2，点数为 `floor(rate × ms / 1000)`，最多 50,000。采完后沿用 `DATA` 与 `DATA_END` 逐段回传。发送原有 `ADC SAMPLE ADC0 STOP` 可中止。 |

例如 `SCOPE START 0 500000 4096 FALL 1650 75 10000` 在 ADC0 下降越过 1.65 V 时触发，触发点为 3,072。电压换算为 `raw × 3.3 / 4095`。示波器与连续采样共用 ADC 和 8,192 点环形缓冲，下次采集将覆盖原始数据。

`ADC SAMPLE ADC0 500000 100 BUFFER` 采集 50,000 点。板端将前段压成每两点 3 字节，末段保留在 DMA 环形缓冲。缓存模式和逻辑分析仪、MicroPython 运行共用内存，启动会使上一次板端逻辑采集失效。主机应检查 `EVT ADC_OVERRUN` 和实际点数。常规 `ADC SAMPLE` 与二进制 `0x62` 边采边发。二进制缓存请求 `0x67` 的回传格式和校验步骤见第 11.7 节。

ADC 采样率受分频精度限制。接近满速时在约 494,845 Hz 与 500,000 Hz 之间选择最近档。文本采样命令在取整后的速率与请求值不同时附带 `rate`，示波器以 `SCOPE STAT` 的 `rate` 为准。模拟 CSV 使用 `time_s,ADC0_raw,voltage_v,trigger` 表头，通道号随实测通道变化，触发点标 1，其余为 0。频谱按整段数据去直流、加 Hann 窗并补零至 2 的整数次幂后计算。

### 12.7 四路独立脉冲与扫频

工具版 v1.0.0 在 PWM1–4 引脚上提供独立脉冲。先用 `INFO` 确认 `gen=4`。`PWM CFG` 配置原有硬件 PWM，`PWM TICK` 用于单路方波与周期回调。需要四路同时输出 1 Hz 或指定脉宽时使用 `GEN START`。

| 文本命令 | 说明 |
| --- | --- |
| `GEN START <mask> <period_us> <width_us> <count> <delay_us> [invert_mask] [last_period_us]` | 同一请求选中的各路同步启动。分开发送请求可以为其他空闲通道设置独立周期和脉宽。 |
| `GEN STAT [ch]` | 查询 PWM1–4 中的一路，默认 1。返回当前活动掩码及本路状态，停止后可读取最后一组统计。 |
| `GEN STOP [mask]` | 停止选中通道并拉低输出。省略掩码时停止全部独立脉冲。 |

- `mask` 为十进制 1–15，位值 1、2、4、8 对应 PWM1、PWM2、PWM3、PWM4。`invert_mask` 默认为 0，只能选中 `mask` 包含的通道。反相后 `width_us` 表示低电平宽度。
- 起止周期均为 1,000–100,000,000 µs，对应 0.01–1,000 Hz。脉宽和其余时间各至少 100 µs。`delay_us` 取 0–100,000,000，表示启动时增加的延迟。
- `count` 取 0–1,000,000，0 为连续。省略末周期时频率固定。指定不同末周期时，次数至少为 2，周期从首值线性过渡到末值，脉宽固定。
- `GEN STAT` 的 `mask` 表示活动通道，`ch` 是查询通道号。`period`、`width` 单位为 µs，`count`、`sent` 为目标与已发脉冲数，`level`、`invert` 为引脚电平和反相标志。硬件定时器中断调度边沿，`late` 记录最大迟到时间（µs）。错过下一边沿时该路停止并置 `missed=1`。

例如，同时启动四路 1 Hz、25% 占空比脉冲，每路 3 次。在运行期间查看第 1 路统计，或提前停止所有通道。

```text
GEN START 15 1000000 250000 3 0
GEN STAT 1
GEN STOP
```

PWM2、PWM3 可同时使用独立脉冲。与普通硬件 PWM 混用时，请先释放共享计数器。独立脉冲可与逻辑采集并行。进入二进制模式、运行序列或自主时序、启动脚本、写入配置前，先停止手动脉冲。关闭网页控制会话或释放串口 DTR 时，固件会停止这类脉冲。脚本启动的脉冲由脚本生命周期管理。

### 12.8 板载文件库

工具版 v1.3.0 通过文本 `INFO` 返回 `fs=12 test=1 history=32`。`FS` 和 `TEST` 可通过 USB 串口文本模式或板载页面使用。参数默认按十进制解析。文件内容、文件名、方案名和工程名采用连续的十六进制字节，名称先编码为 UTF-8，CRC32 采用与 `PY BEGIN` 相同的算法。每行指令最长 511 字节，命令和响应一一对应。

| 文本命令 | 参数与返回值 |
| --- | --- |
| `FS STAT` | `slots=12 max=65280 used=N mask=M`。`used` 为当前文件总字节数。`mask` 最低位对应文件位 1，最高使用位对应文件位 12。 |
| `FS INFO <slot>` | 文件位 1–12，返回 `slot gen size crc name`。空位返回 `E_NOTFOUND`。 |
| `FS BEGIN <slot> <gen> <size> <crc> <name>` | 建立一次上传。新建时 `gen=0`，覆盖时使用刚读到的版本。文件大小 0–65,280 字节，文件名 1–72 字节，全库唯一。 |
| `FS WRITE <offset> <hex>` | 从偏移 0 连续写入，每次 1–192 字节。偏移必须等于已接受的总字节数。 |
| `FS END` / `FS ABORT` | 前者核对长度与 CRC32 后提交，后者丢弃正在上传的内容。上传中途断连后从 `FS BEGIN` 重试。 |
| `FS READ <slot> <gen> <offset> <length>` | 读取 1–192 字节，响应带 `offset`、`hex`。拼接后对照 `FS INFO` 核验长度和 CRC32。 |
| `FS DEL <slot> <gen>` | 删除指定版本。读取、覆盖或删除时版本不匹配返回 `E_CFG`，应重新获取目录。 |

文件位独立使用双槽，写入备用槽后最后提交文件头，启动时优先选择 CRC 有效的最新版本。文件库与开机脚本 `main.py`、当前执行方案、历史记录各自保存。控制台识别 `.py`、`.iodock.json`、`.plan.json` 和 `.dash.json`，其它文件可作为二进制附件下载。脚本编辑器和 `PY` 接口仍以 16 KiB 为上限。

例如在空的文件位 1 写入 `a.txt`，内容为两个字节 `hi`。读取前从 `FS INFO 1` 取得实际的 `gen`。

```text
FS BEGIN 1 0 2 d8932aac 612e747874
FS WRITE 0 6869
FS END
FS INFO 1
FS READ 1 <gen> 0 2
```

### 12.9 脱机测试与历史记录

| 文本命令 | 参数与返回值 |
| --- | --- |
| `TEST BEGIN <repeat> <delay> <stop> <rate> <name> [project]` | 建立 RAM 草稿。1–1,000 轮，轮间等待 0–60,000 ms，`stop=1` 表示失败即停。I²C 速率 100、400 或 1,000 kHz。方案名 1–72 字节，工程名可选，最多 144 字节。 |
| `TEST ADD IO <ch> <expected>` | 读取 IO1–6 的当前电平，期望值为 0 或 1。保持原引脚方向。 |
| `TEST ADD ADC <ch> <low> <high> <gain> <offset>` | ADC0–2，闭区间上下限 −20,000,000 至 20,000,000 µV，增益 10,000–5,000,000 ppm，偏移 ±3,300,000 µV。校准电压为 `(raw × 3.3 / 4095 × gain + offset) / 1000000` V。 |
| `TEST ADD I2C <addr> <reg> <expected>` | 7 位地址 8–119，寄存器与期望值均为 0–255。读取一个字节。测试结束后恢复原总线速率。 |
| `TEST SAVE <0或1>` | 将草稿提交为当前方案，并指定是否上电运行。每个方案 1–16 步，轮数乘以步骤数最多 1,000。 |
| `TEST AUTO <0或1>` | 单独切换已保存方案的开机运行。与 `PY AUTO 1`、开机动作序列互斥。存在冲突时返回 `E_CFG`。 |
| `TEST RUN [utc_ms]` | 运行当前方案。可传入本次报告的 UTC 毫秒时间戳，范围为 2000 至 2099 年。该时间仅用于记录。 |
| `TEST STAT` | `state=EMPTY/READY/RUN/DONE/FAIL/STOPPED/ERROR`，以及 `auto steps total done passed latest rev name`。`latest` 为最近一次已提交的记录号，空库为 0。 |
| `TEST STOP` | 停止当前测试并保存已完成的读数。 |
| `TEST LIST` | `ids=` 后用逗号分隔记录号，由新到旧，最多 32 条。 |
| `TEST INFO <id>` | `id=0` 读取当前方案，正数读取该次测试的方案快照。包括 `name steps repeat delay stop rate auto` 和可选的 `project`。历史另含 `state done passed utc uptime elapsed fw crc`。三个时间字段均为毫秒。 |
| `TEST STEP <id> <index>` | 读取第 1–16 步，`kind` 为 `io`、`adc` 或 `i2c`。按类型取 `ch reg expected low high gain offset`，I²C 的 `ch` 为从机地址。 |
| `TEST READ <id> <offset> <length>` | 正数记录号，偏移和长度以字节为单位。每次 1–192 字节，返回 `offset` 与 `hex`。按顺序读取 `done × 2` 字节并对照 `TEST INFO` 的 `crc` 校验。 |
| `TEST CLEAR` / `TEST ERASE` | 前者清除板上方案和开机选择，后者清空测试历史。 |

每条读数为小端 uint16，位 15 表示通过，位 14 表示读取错误。位 14 置位时低 14 位为协议错误码，例如 7 为 `E_NACK`。其它情况下低 14 位为电平、12 位 ADC 原始值或寄存器字节。记录按轮次、步骤顺序排列。失败即停、停止操作会缩短实际记录，已执行读数通过率为 `passed / done`，`done=0` 时显示空值。

板卡从启动到结束独立执行，`BENCH STAT` 返回 `owner=TEST`。启动前结束采集、脚本、SWD、时序、独立脉冲、灯带和动作序列。测试过程中冲突操作返回 `E_BUSY`。保持供电可关闭网页或串口。每次结束或主动停止后写入一份记录，写满后覆盖最早记录。运行途中失电时，本轮尚未提交的数据会丢失。若开启上电运行，下次启动从第一步重新执行。缺少外部时间且尚未 UTC 校时时返回 `utc=0`，以启动后时间 `uptime` 标记该次测试。

例如连续 3 轮检查 IO1 高电平和 ADC0 的 0–3.3 V 范围，轮间等待 200 ms。完成后从 `TEST LIST` 选择记录号，按实际 `done` 计算读取长度。

```text
TEST BEGIN 3 200 0 400 74657374
TEST ADD IO 1 1
TEST ADD ADC 0 0 3300000 1000000 0
TEST SAVE 0
TEST RUN
TEST STAT
TEST LIST
TEST INFO <id>
TEST STEP <id> 1
TEST READ <id> 0 12
```
