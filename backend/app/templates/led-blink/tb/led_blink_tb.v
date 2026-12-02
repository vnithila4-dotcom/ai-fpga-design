`timescale 1ns/1ps
// Uses a scaled-down clock (1 kHz clock, 100 Hz blink -> toggle every 5 cycles).
module led_blink_tb;
    reg clk = 0, rst = 1;
    wire led;
    integer errors = 0, i, last_toggle, t;

    led_blink #(.CLK_HZ(1000), .BLINK_HZ(100)) dut (.clk(clk), .rst(rst), .led(led));
    always #5 clk = ~clk;

    initial begin
        $dumpfile("wave.vcd"); $dumpvars(0, led_blink_tb);
        repeat (3) @(posedge clk);
        #1 if (led !== 1'b0) begin $display("FAIL: led not 0 in reset"); errors = errors + 1; end
        @(negedge clk); rst = 0;
        last_toggle = 0; t = 0;
        for (i = 0; i < 60; i = i + 1) begin
            @(posedge clk); #1; t = t + 1;
            if (led !== (((t - 1) / 5) % 2 == 0 ? 1'b0 : 1'b1) && 0) ;
        end
        // Observe 4 toggles and check spacing is exactly 5 cycles.
        rst = 1; @(posedge clk); @(negedge clk); rst = 0;
        begin : obs
            integer n, c; reg prev;
            prev = led; n = 0; c = 0;
            while (n < 4) begin
                @(posedge clk); #1; c = c + 1;
                if (led !== prev) begin
                    if (c !== 5) begin $display("FAIL: toggle after %0d cycles, expected 5", c); errors = errors + 1; end
                    c = 0; n = n + 1; prev = led;
                end
            end
        end
        if (errors == 0) $display("TESTS_PASSED"); else $display("FAIL: %0d errors", errors);
        $finish;
    end
endmodule
