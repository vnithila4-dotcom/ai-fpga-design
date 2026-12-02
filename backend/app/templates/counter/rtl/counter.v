// WIDTH-bit up counter with enable. `wrap` pulses for one cycle when the count rolls over.
module counter #(
    parameter WIDTH = 8
) (
    input  wire             clk,
    input  wire             rst,    // active-high, synchronous
    input  wire             en,
    output reg  [WIDTH-1:0] count,
    output reg              wrap
);
    always @(posedge clk) begin
        if (rst) begin
            count <= {WIDTH{1'b0}};
            wrap  <= 1'b0;
        end else begin
            wrap <= 1'b0;
            if (en) begin
                count <= count + 1'b1;
                if (count == {WIDTH{1'b1}}) wrap <= 1'b1;
            end
        end
    end
endmodule
