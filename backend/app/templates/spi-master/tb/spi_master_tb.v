`timescale 1ns/1ps
// A behavioural SPI slave (mode 0) returns slave_tx and records what the master sent.
module spi_master_tb;
    reg clk = 0, rst = 1, start = 0;
    reg [7:0] tx_data = 0, slave_tx = 0;
    wire [7:0] rx_data;
    wire done, busy, sclk, mosi, cs_n;
    integer errors = 0, edges;

    reg [7:0] sh_out, slave_rx;
    wire miso = sh_out[7];

    spi_master #(.CLK_DIV(3)) dut (.clk(clk), .rst(rst), .start(start), .tx_data(tx_data), .rx_data(rx_data),
        .done(done), .busy(busy), .sclk(sclk), .mosi(mosi), .miso(miso), .cs_n(cs_n));
    always #5 clk = ~clk;

    always @(negedge cs_n) begin sh_out = slave_tx; slave_rx = 0; edges = 0; end
    always @(posedge sclk) if (!cs_n) begin slave_rx = {slave_rx[6:0], mosi}; edges = edges + 1; end
    always @(negedge sclk) if (!cs_n) sh_out = {sh_out[6:0], 1'b0};

    task xfer(input [7:0] m, input [7:0] s);
        begin
            slave_tx = s;
            @(negedge clk); tx_data = m; start = 1;
            @(negedge clk); start = 0;
            @(posedge done); #1;
            if (rx_data !== s) begin $display("FAIL: master got 0x%02h expected 0x%02h", rx_data, s); errors = errors + 1; end
            if (slave_rx !== m) begin $display("FAIL: slave got 0x%02h expected 0x%02h", slave_rx, m); errors = errors + 1; end
            if (edges !== 8) begin $display("FAIL: %0d SCLK pulses, expected 8", edges); errors = errors + 1; end
            @(posedge clk); #1;
            if (cs_n !== 1'b1 || busy !== 1'b0) begin $display("FAIL: cs_n/busy not released"); errors = errors + 1; end
        end
    endtask

    initial begin
        $dumpfile("wave.vcd"); $dumpvars(0, spi_master_tb);
        repeat (3) @(posedge clk);
        @(negedge clk); rst = 0;
        repeat (2) @(posedge clk);
        if (cs_n !== 1'b1 || sclk !== 1'b0) begin $display("FAIL: idle levels wrong"); errors = errors + 1; end
        xfer(8'h3C, 8'hA5);
        xfer(8'hFF, 8'h00);
        xfer(8'h81, 8'h7E);
        if (errors == 0) $display("TESTS_PASSED"); else $display("FAIL: %0d errors", errors);
        $finish;
    end
endmodule
