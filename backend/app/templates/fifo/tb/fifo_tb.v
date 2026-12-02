`timescale 1ns/1ps
module fifo_tb;
    localparam W = 8, D = 8;
    reg clk = 0, rst = 1, wr_en = 0, rd_en = 0;
    reg [W-1:0] wr_data = 0;
    wire [W-1:0] rd_data;
    wire full, empty;
    wire [$clog2(D):0] count;
    integer errors = 0, i;

    sync_fifo #(.DATA_W(W), .DEPTH(D)) dut (.clk(clk), .rst(rst), .wr_en(wr_en), .wr_data(wr_data),
        .rd_en(rd_en), .rd_data(rd_data), .full(full), .empty(empty), .count(count));
    always #5 clk = ~clk;

    task push(input [W-1:0] v);
        begin @(negedge clk); wr_en = 1; wr_data = v; @(negedge clk); wr_en = 0; end
    endtask
    task pop_check(input [W-1:0] exp);
        begin @(negedge clk); rd_en = 1; @(negedge clk); rd_en = 0;
            if (rd_data !== exp) begin $display("FAIL: popped 0x%02h expected 0x%02h", rd_data, exp); errors = errors + 1; end
        end
    endtask

    initial begin
        $dumpfile("wave.vcd"); $dumpvars(0, fifo_tb);
        repeat (3) @(posedge clk);
        @(negedge clk); rst = 0;
        if (!empty || full || count !== 0) begin $display("FAIL: bad state after reset"); errors = errors + 1; end
        for (i = 0; i < D; i = i + 1) push(8'h10 + i);
        if (!full || count !== D) begin $display("FAIL: expected full, count=%0d", count); errors = errors + 1; end
        push(8'hEE);   // overflow write must be ignored
        if (count !== D) begin $display("FAIL: overflow changed count"); errors = errors + 1; end
        for (i = 0; i < D; i = i + 1) pop_check(8'h10 + i);
        if (!empty || count !== 0) begin $display("FAIL: expected empty"); errors = errors + 1; end
        // interleaved
        push(8'hA1); push(8'hA2); pop_check(8'hA1); push(8'hA3); pop_check(8'hA2); pop_check(8'hA3);
        if (!empty) begin $display("FAIL: expected empty at end"); errors = errors + 1; end
        if (errors == 0) $display("TESTS_PASSED"); else $display("FAIL: %0d errors", errors);
        $finish;
    end
endmodule
