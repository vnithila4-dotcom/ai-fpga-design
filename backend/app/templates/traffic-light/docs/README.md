# Traffic light controller
Four-state FSM (NS green → NS yellow → EW green → EW yellow). A shared timer counts clock cycles in each state.
In hardware, generate a 1 Hz enable from the board clock and count seconds instead of raw cycles.
The testbench checks the exact timing of both full cycles and a safety invariant on every clock edge.
