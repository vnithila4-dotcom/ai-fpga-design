# Binary counter
`WIDTH`-bit up counter. `en` gates counting, `wrap` is a one-cycle pulse registered with the roll-over.
The testbench compares against a behavioural model across a full wrap, enable hold and synchronous reset.
