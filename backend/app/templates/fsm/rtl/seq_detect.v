// Moore FSM detecting the bit pattern 1011 on `din` (overlapping matches allowed).
module seq_detect (
    input  wire clk,
    input  wire rst,
    input  wire din,
    output wire detected
);
    localparam S0 = 3'd0,  // no progress
               S1 = 3'd1,  // saw 1
               S2 = 3'd2,  // saw 10
               S3 = 3'd3,  // saw 101
               S4 = 3'd4;  // saw 1011 (match)

    reg [2:0] state, next;

    always @(posedge clk) begin
        if (rst) state <= S0;
        else     state <= next;
    end

    always @(*) begin
        case (state)
            S0: next = din ? S1 : S0;
            S1: next = din ? S1 : S2;
            S2: next = din ? S3 : S0;
            S3: next = din ? S4 : S2;
            S4: next = din ? S1 : S2;   // overlap: ...1011 then 1 -> "1", then 0 -> "10"
            default: next = S0;
        endcase
    end

    assign detected = (state == S4);
endmodule
