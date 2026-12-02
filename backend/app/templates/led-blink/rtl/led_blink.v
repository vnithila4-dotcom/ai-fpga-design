// LED blink: toggles `led` every HALF_PERIOD clock cycles.
// Default: 50 MHz clock, 1 Hz blink -> toggles every 25,000,000 cycles.
module led_blink #(
    parameter CLK_HZ   = 50_000_000,
    parameter BLINK_HZ = 1
) (
    input  wire clk,
    input  wire rst,   // active-high, synchronous
    output reg  led
);
    localparam integer HALF_PERIOD = CLK_HZ / (2 * BLINK_HZ);
    localparam integer CW = $clog2(HALF_PERIOD + 1);

    reg [CW-1:0] cnt;

    always @(posedge clk) begin
        if (rst) begin
            cnt <= 0;
            led <= 1'b0;
        end else if (cnt == HALF_PERIOD - 1) begin
            cnt <= 0;
            led <= ~led;
        end else begin
            cnt <= cnt + 1'b1;
        end
    end
endmodule
