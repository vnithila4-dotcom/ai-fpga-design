`timescale 1ns/1ps
// Scaled-down: 16 clocks per bit. Receiver model samples mid-bit and checks framing.
module uart_tx_tb;
    localparam CPB = 16;
    reg clk = 0, rst = 1, start = 0;
    reg [7:0] data = 0;
    wire tx, busy;
    integer errors = 0;
    reg [7:0] got;

    uart_tx #(.CLKS_PER_BIT(CPB)) dut (.clk(clk), .rst(rst), .start(start), .data_in(data), .tx(tx), .busy(busy));
    always #5 clk = ~clk;

    task send_and_check(input [7:0] b);
        integer i;
        begin
            @(negedge clk); data = b; start = 1;
            @(negedge clk); start = 0;
            // wait for start-bit falling edge
            while (tx !== 1'b0) @(posedge clk);
            repeat (CPB/2) @(posedge clk);          // middle of start bit
            if (tx !== 1'b0) begin $display("FAIL: start bit not low"); errors = errors + 1; end
            for (i = 0; i < 8; i = i + 1) begin
                repeat (CPB) @(posedge clk);
                got[i] = tx;
            end
            repeat (CPB) @(posedge clk);
            if (tx !== 1'b1) begin $display("FAIL: stop bit not high for 0x%02h", b); errors = errors + 1; end
            if (got !== b) begin $display("FAIL: sent 0x%02h received 0x%02h", b, got); errors = errors + 1; end
            repeat (CPB) @(posedge clk);
            if (busy !== 1'b0) begin $display("FAIL: still busy after frame"); errors = errors + 1; end
        end
    endtask

    initial begin
        $dumpfile("wave.vcd"); $dumpvars(0, uart_tx_tb);
        repeat (3) @(posedge clk);
        #1 if (tx !== 1'b1) begin $display("FAIL: idle line not high"); errors = errors + 1; end
        @(negedge clk); rst = 0;
        send_and_check(8'h55);
        send_and_check(8'hA3);
        send_and_check(8'h00);
        send_and_check(8'hFF);
        if (errors == 0) $display("TESTS_PASSED"); else $display("FAIL: %0d errors", errors);
        $finish;
    end
endmodule
