`timescale 1ns/1ps
module seq_detect_tb;
    reg clk = 0, rst = 1, din = 0;
    wire detected;
    reg [3:0] hist = 0;
    reg model_det;
    integer errors = 0;
    integer i;
    integer nmatch = 0;
    reg [63:0] stream;

    seq_detect dut (.clk(clk), .rst(rst), .din(din), .detected(detected));
    always #5 clk = ~clk;

    initial begin
        $dumpfile("wave.vcd"); $dumpvars(0, seq_detect_tb);
        stream = 64'hB6BB_5B0F_BB6B_29AB;
        repeat (2) @(posedge clk);
        @(negedge clk); rst = 0;
        for (i = 63; i >= 0; i = i - 1) begin
            @(negedge clk); din = stream[i];
            hist = {hist[2:0], stream[i]};
            @(posedge clk); #1;
            // reference model: last four bits seen == 1011 (valid once 4 bits have been shifted in)
            model_det = (hist == 4'b1011) && (i <= 60);
            if (detected !== model_det) begin
                $display("FAIL: bit %0d hist=%b detected=%b expected=%b", 63 - i, hist, detected, model_det);
                errors = errors + 1;
            end
            if (model_det) nmatch = nmatch + 1;
        end
        if (nmatch == 0) begin $display("FAIL: stream contained no matches"); errors = errors + 1; end
        if (errors == 0) $display("TESTS_PASSED (%0d matches)", nmatch); else $display("FAIL: %0d errors", errors);
        $finish;
    end
endmodule
