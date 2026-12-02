# Synchronous FIFO
Pointer-with-extra-bit design: `count = wptr - rptr`. `DEPTH` must be a power of two.
`rd_data` is registered: it updates the cycle after `rd_en`. Writes when full and reads when empty are ignored.
Memory is inferred as RAM by synthesis tools where supported; use the Synthesis panel to see what your target maps it to.
