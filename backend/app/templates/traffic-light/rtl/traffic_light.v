// North-South / East-West intersection. Durations are in clock cycles (use a tick divider in a real design).
module traffic_light #(
    parameter GREEN_CYCLES  = 20,
    parameter YELLOW_CYCLES = 4
) (
    input  wire clk,
    input  wire rst,
    output wire ns_red, ns_yellow, ns_green,
    output wire ew_red, ew_yellow, ew_green
);
    localparam NS_G = 2'd0, NS_Y = 2'd1, EW_G = 2'd2, EW_Y = 2'd3;
    reg [1:0]  state;
    reg [15:0] timer;

    always @(posedge clk) begin
        if (rst) begin
            state <= NS_G; timer <= 0;
        end else begin
            case (state)
                NS_G: if (timer == GREEN_CYCLES  - 1) begin state <= NS_Y; timer <= 0; end else timer <= timer + 1'b1;
                NS_Y: if (timer == YELLOW_CYCLES - 1) begin state <= EW_G; timer <= 0; end else timer <= timer + 1'b1;
                EW_G: if (timer == GREEN_CYCLES  - 1) begin state <= EW_Y; timer <= 0; end else timer <= timer + 1'b1;
                EW_Y: if (timer == YELLOW_CYCLES - 1) begin state <= NS_G; timer <= 0; end else timer <= timer + 1'b1;
            endcase
        end
    end

    assign ns_green  = (state == NS_G);
    assign ns_yellow = (state == NS_Y);
    assign ns_red    = (state == EW_G) || (state == EW_Y);
    assign ew_green  = (state == EW_G);
    assign ew_yellow = (state == EW_Y);
    assign ew_red    = (state == NS_G) || (state == NS_Y);
endmodule
