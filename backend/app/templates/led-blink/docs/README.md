# LED blink
Divides the input clock to toggle an LED at `BLINK_HZ`.

| Port | Dir | Description |
|---|---|---|
| clk | in | board clock |
| rst | in | active-high synchronous reset |
| led | out | blinking output |

Parameters: `CLK_HZ` (default 50 MHz), `BLINK_HZ` (default 1 Hz).
The testbench scales the clock down so simulation finishes quickly and checks the toggle spacing is exactly `CLK_HZ/(2*BLINK_HZ)` cycles.
