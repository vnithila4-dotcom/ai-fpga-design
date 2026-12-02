`timescale 1ns/1ps
module traffic_light_tb;
    localparam G = 6, Y = 3;
    reg clk = 0, rst = 1;
    wire nsr, nsy, nsg, ewr, ewy, ewg;
    integer errors = 0;
    integer cyc;
    integer idx;
    reg [1:0] exp_state; integer exp_left;

    traffic_light #(.GREEN_CYCLES(G), .YELLOW_CYCLES(Y)) dut (.clk(clk), .rst(rst),
        .ns_red(nsr), .ns_yellow(nsy), .ns_green(nsg), .ew_red(ewr), .ew_yellow(ewy), .ew_green(ewg));
    always #5 clk = ~clk;

    // Safety invariant checked every cycle: exactly one colour per road, never both roads non-red.
    always @(posedge clk) if (!rst) begin
        #1;
        if ((nsr + nsy + nsg) !== 1 || (ewr + ewy + ewg) !== 1) begin $display("FAIL: not exactly one colour t=%0t", $time); errors = errors + 1; end
        if (!nsr && !ewr) begin $display("FAIL: conflicting greens/yellows t=%0t", $time); errors = errors + 1; end
    end

    initial begin
        $dumpfile("wave.vcd"); $dumpvars(0, traffic_light_tb);
        repeat (3) @(posedge clk);
        @(negedge clk); rst = 0;
        // Expected sequence: NS green G, NS yellow Y, EW green G, EW yellow Y, repeat.
        for (cyc = 0; cyc < 2 * (2*G + 2*Y); cyc = cyc + 1) begin
            @(posedge clk); #2; idx = (cyc + 1) % (2*G + 2*Y);
            case (0)
                default: begin
                    if (idx < G)           begin if (!nsg || !ewr) begin $display("FAIL cyc %0d: expected NS green", cyc); errors = errors + 1; end end
                    else if (idx < G+Y)    begin if (!nsy || !ewr) begin $display("FAIL cyc %0d: expected NS yellow", cyc); errors = errors + 1; end end
                    else if (idx < 2*G+Y)  begin if (!ewg || !nsr) begin $display("FAIL cyc %0d: expected EW green", cyc); errors = errors + 1; end end
                    else                               begin if (!ewy || !nsr) begin $display("FAIL cyc %0d: expected EW yellow", cyc); errors = errors + 1; end end
                end
            endcase
        end
        if (errors == 0) $display("TESTS_PASSED"); else $display("FAIL: %0d errors", errors);
        $finish;
    end
endmodule
