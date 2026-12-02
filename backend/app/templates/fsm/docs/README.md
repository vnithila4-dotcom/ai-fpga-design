# Sequence detector FSM
Moore machine, five states, overlapping detection of `1011`. `detected` is high for the cycle after the final bit has been clocked in.
The testbench compares against an independent shift-register reference model across a 64-bit stream.
