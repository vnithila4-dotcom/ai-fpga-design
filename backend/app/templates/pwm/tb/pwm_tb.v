`timescale 1ns/1ps
module pwm_tb;
    localparam W = 5, PERIOD = 32;
    reg clk = 0, rst = 1;
    reg [W-1:0] duty = 0;
    wire out;
    integer errors = 0, high, i;
    reg [W-1:0] tests [0:4];
    integer k;

    pwm #(.WIDTH(W)) dut (.clk(clk), .rst(rst), .duty(duty), .out(out));
    always #5 clk = ~clk;

    initial begin
        $dumpfile("wave.vcd"); $dumpvars(0, pwm_tb);
        tests[0] = 0; tests[1] = 1; tests[2] = 8; tests[3] = 16; tests[4] = 31;
        repeat (2) @(posedge clk);
        @(negedge clk); rst = 0;
        for (k = 0; k < 5; k = k + 1) begin
            duty = tests[k];
            repeat (PERIOD) @(posedge clk);   // let the new duty settle for one period
            high = 0;
            for (i = 0; i < PERIOD; i = i + 1) begin
                @(posedge clk); #1;
                if (out) high = high + 1;
            end
            if (high !== tests[k]) begin
                $display("FAIL: duty=%0d measured high=%0d over %0d cycles", tests[k], high, PERIOD);
                errors = errors + 1;
            end
        end
        if (errors == 0) $display("TESTS_PASSED"); else $display("FAIL: %0d errors", errors);
        $finish;
    end
endmodule
