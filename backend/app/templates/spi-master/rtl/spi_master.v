// SPI master, CPOL=0 CPHA=0, MSB first, 8 bits. SCLK = clk / (2*CLK_DIV).
module spi_master #(
    parameter CLK_DIV = 4
) (
    input  wire       clk,
    input  wire       rst,
    input  wire       start,        // pulse while !busy
    input  wire [7:0] tx_data,
    output reg  [7:0] rx_data,      // valid when `done` pulses
    output reg        done,
    output wire       busy,
    output reg        sclk,
    output wire       mosi,
    input  wire       miso,
    output reg        cs_n
);
    localparam IDLE = 2'd0, RUN = 2'd1, FIN = 2'd2;
    localparam integer CW = $clog2(CLK_DIV + 1);

    reg [1:0]    state;
    reg [CW-1:0] div;
    reg [2:0]    bit_cnt;
    reg [7:0]    tx_sh, rx_sh;

    assign mosi = tx_sh[7];
    assign busy = (state != IDLE);

    always @(posedge clk) begin
        done <= 1'b0;
        if (rst) begin
            state <= IDLE; sclk <= 1'b0; cs_n <= 1'b1; div <= 0; bit_cnt <= 0;
            tx_sh <= 0; rx_sh <= 0; rx_data <= 0;
        end else begin
            case (state)
                IDLE: begin
                    sclk <= 1'b0; cs_n <= 1'b1;
                    if (start) begin
                        tx_sh <= tx_data; cs_n <= 1'b0; div <= 0; bit_cnt <= 0; state <= RUN;
                    end
                end
                RUN: begin
                    if (div == CLK_DIV - 1) begin
                        div <= 0;
                        if (!sclk) begin                 // rising edge: sample MISO
                            sclk  <= 1'b1;
                            rx_sh <= {rx_sh[6:0], miso};
                        end else begin                   // falling edge: shift out next bit
                            sclk <= 1'b0;
                            if (bit_cnt == 3'd7) state <= FIN;
                            else begin bit_cnt <= bit_cnt + 1'b1; tx_sh <= {tx_sh[6:0], 1'b0}; end
                        end
                    end else div <= div + 1'b1;
                end
                FIN: begin
                    cs_n <= 1'b1; rx_data <= rx_sh; done <= 1'b1; state <= IDLE;
                end
            endcase
        end
    end
endmodule
