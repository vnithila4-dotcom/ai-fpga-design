`timescale 1ns/1ps
module uart_rx_tb;
    localparam CPB = 16;
    reg clk = 0, rst = 1, rx = 1;
    wire [7:0] data_out;
    wire valid, frame_err;
    integer errors = 0, nvalid = 0;
    reg [7:0] last; reg lasterr;

    uart_rx #(.CLKS_PER_BIT(CPB)) dut (.clk(clk), .rst(rst), .rx(rx), .data_out(data_out), .valid(valid), .frame_err(frame_err));
    always #5 clk = ~clk;
    always @(posedge clk) if (valid) begin last <= data_out; lasterr <= frame_err; nvalid <= nvalid + 1; end

    task send(input [7:0] b, input stop);
        integer i;
        begin
            rx = 0; repeat (CPB) @(posedge clk);
            for (i = 0; i < 8; i = i + 1) begin rx = b[i]; repeat (CPB) @(posedge clk); end
            rx = stop; repeat (CPB) @(posedge clk);
            rx = 1; repeat (CPB/2) @(posedge clk);
        end
    endtask

    task expect_byte(input [7:0] b, input exp_err, input integer n);
        begin
            repeat (3) @(posedge clk);
            if (nvalid !== n) begin $display("FAIL: valid count %0d expected %0d", nvalid, n); errors = errors + 1; end
            else if (last !== b || lasterr !== exp_err) begin
                $display("FAIL: got 0x%02h err=%b, expected 0x%02h err=%b", last, lasterr, b, exp_err); errors = errors + 1;
            end
        end
    endtask

    initial begin
        $dumpfile("wave.vcd"); $dumpvars(0, uart_rx_tb);
        repeat (4) @(posedge clk);
        @(negedge clk); rst = 0;
        repeat (CPB) @(posedge clk);
        send(8'h55, 1); expect_byte(8'h55, 0, 1);
        send(8'hC7, 1); expect_byte(8'hC7, 0, 2);
        send(8'h00, 1); expect_byte(8'h00, 0, 3);
        send(8'hFF, 1); expect_byte(8'hFF, 0, 4);
        send(8'h3A, 0); expect_byte(8'h3A, 1, 5);   // framing error: stop bit low
        if (errors == 0) $display("TESTS_PASSED"); else $display("FAIL: %0d errors", errors);
        $finish;
    end
endmodule
