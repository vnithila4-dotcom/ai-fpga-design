// UART receiver, 8N1, LSB first. Samples each bit in the middle of its period.
// CLKS_PER_BIT = CLK_HZ / BAUD  (50e6 / 115200 ~= 434). Use an even value >= 4.
module uart_rx #(
    parameter CLKS_PER_BIT = 434
) (
    input  wire       clk,
    input  wire       rst,
    input  wire       rx,
    output reg  [7:0] data_out,
    output reg        valid,        // one-cycle pulse when a byte is received
    output reg        frame_err     // stop bit was not high (pulses with valid)
);
    localparam IDLE = 2'd0, START = 2'd1, DATA = 2'd2, STOP = 2'd3;
    localparam integer CW = $clog2(CLKS_PER_BIT);

    reg rx_m, rx_s;                  // synchroniser
    always @(posedge clk) begin rx_m <= rx; rx_s <= rx_m; end

    reg [1:0]    state;
    reg [CW-1:0] cnt;
    reg [2:0]    bit_idx;
    reg [7:0]    shreg;

    always @(posedge clk) begin
        valid <= 1'b0; frame_err <= 1'b0;
        if (rst) begin
            state <= IDLE; cnt <= 0; bit_idx <= 0; shreg <= 0; data_out <= 0;
        end else begin
            case (state)
                IDLE: begin
                    cnt <= 0; bit_idx <= 0;
                    if (rx_s == 1'b0) state <= START;
                end
                START: begin // wait to the middle of the start bit and confirm it is still low
                    if (cnt == (CLKS_PER_BIT/2) - 1) begin
                        cnt <= 0;
                        state <= (rx_s == 1'b0) ? DATA : IDLE;
                    end else cnt <= cnt + 1'b1;
                end
                DATA: begin
                    if (cnt == CLKS_PER_BIT - 1) begin
                        cnt <= 0;
                        shreg[bit_idx] <= rx_s;
                        if (bit_idx == 3'd7) state <= STOP;
                        else bit_idx <= bit_idx + 1'b1;
                    end else cnt <= cnt + 1'b1;
                end
                STOP: begin
                    if (cnt == CLKS_PER_BIT - 1) begin
                        cnt <= 0; state <= IDLE;
                        data_out <= shreg; valid <= 1'b1; frame_err <= (rx_s != 1'b1);
                    end else cnt <= cnt + 1'b1;
                end
            endcase
        end
    end
endmodule
