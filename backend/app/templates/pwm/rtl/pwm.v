// PWM: output is high for `duty` of every 2^WIDTH clock cycles (duty=0 -> always low).
module pwm #(
    parameter WIDTH = 8
) (
    input  wire             clk,
    input  wire             rst,
    input  wire [WIDTH-1:0] duty,
    output reg              out
);
    reg [WIDTH-1:0] cnt;
    always @(posedge clk) begin
        if (rst) begin
            cnt <= 0;
            out <= 1'b0;
        end else begin
            cnt <= cnt + 1'b1;
            out <= (cnt < duty);
        end
    end
endmodule
