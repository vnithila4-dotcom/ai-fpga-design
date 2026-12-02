# UART receiver (8N1)
Two-flop input synchroniser, start-bit validation at mid-bit, per-bit mid-point sampling.
`valid` pulses for one cycle with `data_out`; `frame_err` pulses with it if the stop bit was low.
Use `CLKS_PER_BIT = CLK_HZ / BAUD` (50 MHz, 115200 baud -> 434).
