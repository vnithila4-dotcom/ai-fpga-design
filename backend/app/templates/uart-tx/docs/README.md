# UART transmitter (8N1)
`CLKS_PER_BIT = CLK_HZ / BAUD`. For 50 MHz and 115200 baud use 434 (actual baud 115207, +0.006 % error).
Pulse `start` while `busy` is low. Frame: start bit (0), 8 data bits LSB first, stop bit (1).
The testbench uses 16 clocks/bit and a mid-bit sampling receiver model.
