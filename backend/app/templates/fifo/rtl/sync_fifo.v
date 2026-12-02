// Single-clock FIFO. DEPTH must be a power of two. Writes when full / reads when empty are ignored.
module sync_fifo #(
    parameter DATA_W = 8,
    parameter DEPTH  = 16
) (
    input  wire              clk,
    input  wire              rst,
    input  wire              wr_en,
    input  wire [DATA_W-1:0] wr_data,
    input  wire              rd_en,
    output reg  [DATA_W-1:0] rd_data,
    output wire              full,
    output wire              empty,
    output wire [$clog2(DEPTH):0] count
);
    localparam AW = $clog2(DEPTH);
    reg [DATA_W-1:0] mem [0:DEPTH-1];
    reg [AW:0] wptr, rptr;

    assign count = wptr - rptr;
    assign full  = (count == DEPTH);
    assign empty = (wptr == rptr);

    wire do_wr = wr_en && !full;
    wire do_rd = rd_en && !empty;

    always @(posedge clk) begin
        if (rst) begin
            wptr <= 0; rptr <= 0; rd_data <= 0;
        end else begin
            if (do_wr) begin mem[wptr[AW-1:0]] <= wr_data; wptr <= wptr + 1'b1; end
            if (do_rd) begin rd_data <= mem[rptr[AW-1:0]]; rptr <= rptr + 1'b1; end
        end
    end
endmodule
