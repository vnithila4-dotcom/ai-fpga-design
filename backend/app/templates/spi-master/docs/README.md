# SPI master (mode 0)
CPOL=0, CPHA=0, MSB first. SCLK frequency = `clk / (2 * CLK_DIV)`. MISO is sampled on the rising edge, MOSI changes on the falling edge.
Pulse `start` with `tx_data`; `done` pulses with `rx_data` valid. Chip-select `cs_n` is asserted for the duration of one 8-bit transfer.
The testbench contains a behavioural mode-0 slave and checks both directions plus SCLK pulse count.
Other modes (CPOL/CPHA) and multi-byte transfers are not implemented.
