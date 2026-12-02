`timescale 1ns/1ps
module counter_tb;
    localparam W = 4;
    reg clk = 0, rst = 1, en = 0;
    wire [W-1:0] count;
    wire wrap;
    reg [W-1:0] model;
    integer errors = 0, i;

    counter #(.WIDTH(W)) dut (.clk(clk), .rst(rst), .en(en), .count(count), .wrap(wrap));
    always #5 clk = ~clk;

    task check(input [W-1:0] exp, input expwrap);
        begin
            if (count !== exp || wrap !== expwrap) begin
                $display("FAIL t=%0t count=%0d (exp %0d) wrap=%b (exp %b)", $time, count, exp, wrap, expwrap);
                errors = errors + 1;
            end
        end
    endtask

    initial begin
        $dumpfile("wave.vcd"); $dumpvars(0, counter_tb);
        model = 0;
        repeat (2) @(posedge clk);
        #1 check(0, 0);
        @(negedge clk); rst = 0; en = 1;
        for (i = 1; i <= 20; i = i + 1) begin
            @(posedge clk); #1;
            model = model + 1;
            check(model, (i % 16) == 0);
        end
        // hold when disabled
        @(negedge clk); en = 0;
        repeat (3) begin @(posedge clk); #1 check(model, 0); end
        // synchronous reset
        @(negedge clk); rst = 1;
        @(posedge clk); #1 check(0, 0);
        if (errors == 0) $display("TESTS_PASSED"); else $display("FAIL: %0d errors", errors);
        $finish;
    end
endmodule
