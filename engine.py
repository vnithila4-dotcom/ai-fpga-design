import json, urllib.request, subprocess, pathlib, re, tempfile, os

def schema_for(system):
    fields = {'interface': {'type':'string'}, 'testbench': {'type':'string'}, 'cases': {'type':'array','items':{'type':'string'}}} if 'interface, testbench, cases' in system else {'rtl':{'type':'string'},'explanation':{'type':'string'}}
    return {'type':'object','properties':fields,'required':list(fields),'additionalProperties':False}

def ask(model, system, prompt):
    body=json.dumps({'model':model,'messages':[{'role':'system','content':system},{'role':'user','content':prompt}],'stream':False,'format':schema_for(system),'options':{'temperature':0.2}}).encode()
    req=urllib.request.Request('http://127.0.0.1:11434/api/chat',body,{'Content-Type':'application/json'})
    with urllib.request.urlopen(req,timeout=300) as r: return json.loads(json.load(r)['message']['content'])

def run(args, folder, timeout=25):
    try:
        p=subprocess.run(args,cwd=folder,capture_output=True,text=True,timeout=timeout)
        return p.returncode,(p.stdout+'\n'+p.stderr)[-12000:]
    except (OSError,subprocess.TimeoutExpired) as e: return 1,str(e)

def validate(code):
    # Conservative guard, not a sandbox. Reject file access, includes and external interfaces.
    code_without_comments=re.sub(r'/\*.*?\*/|//[^\n]*','',code,flags=re.S)
    if re.search(r'`\s*(include|define)|\b(DPI|bind)\b|\$(?!display\b|finish\b|fatal\b|error\b|time\b|random\b|urandom\b|urandom_range\b|clog2\b|signed\b|unsigned\b|bits\b|dumpfile\b|dumpvars\b|stop\b|monitor\b|isunknown\b)\w+',code_without_comments,re.I):
        raise ValueError('Generated code contains unsupported directives or system tasks.')
    for x in re.findall(r'\$dumpfile\s*\((.*?)\)',code_without_comments):
        if x.strip()!='"wave.vcd"': raise ValueError('Only wave.vcd is allowed.')

REFERENCE_TB = r'''`timescale 1ns/1ps
module tb;
reg clk=0, rst=1;
wire [3:0] count;
integer i;
dut uut(.clk(clk), .rst(rst), .count(count));
always #5 clk=~clk;
initial begin
 $dumpfile("wave.vcd"); $dumpvars(0,tb);
 @(posedge clk); #1; if(count !== 0) $fatal(1,"Initial reset failed");
 @(negedge clk); rst=0;
 for(i=1;i<=15;i=i+1) begin
  @(posedge clk); #1; if(count !== i[3:0]) $fatal(1,"Counting failed");
 end
 @(posedge clk); #1; if(count !== 0) $fatal(1,"Overflow failed");
 @(posedge clk); #1; if(count !== 1) $fatal(1,"Increment failed");
 @(negedge clk); rst=1; #1; if(count !== 1) $fatal(1,"Unexpected asynchronous reset");
 @(posedge clk); #1; if(count !== 0) $fatal(1,"Synchronous reset failed");
 $display("TESTS_PASSED"); $finish;
end
endmodule
'''
REFERENCE_SPEC = 'Design a 4-bit up-counter, module dut, input clk and rst, output reg [3:0] count. Active-high synchronous reset: ONLY always @(posedge clk), never posedge rst. If rst is high set count to zero; otherwise count <= count + 1\'b1. Natural 4-bit overflow from 15 to 0.'
REFERENCE_RTL = '''module dut(input wire clk, input wire rst, output reg [3:0] count);
  always @(posedge clk) begin
    if (rst) count <= 4'd0;
    else count <= count + 1'b1;
  end
endmodule
'''

HALF_TB = r'''`timescale 1ns/1ps
module tb;
reg a,b;
wire sum,carry;
dut uut(.a(a),.b(b),.sum(sum),.carry(carry));
initial begin
 $dumpfile("wave.vcd"); $dumpvars(0,tb);
 a=0; b=0; #1; if ({carry,sum} !== 2'b00) $fatal(1,"00 failed");
 a=0; b=1; #1; if ({carry,sum} !== 2'b01) $fatal(1,"01 failed");
 a=1; b=0; #1; if ({carry,sum} !== 2'b01) $fatal(1,"10 failed");
 a=1; b=1; #1; if ({carry,sum} !== 2'b10) $fatal(1,"11 failed");
 $display("TESTS_PASSED"); $finish;
end
endmodule
'''
HALF_SPEC = 'Design a combinational half adder. Module dut, inputs a and b, outputs sum and carry, all single bit. No clock, reset, edge-triggered logic or storage.'
RTL_SYSTEM = ('Return JSON with rtl and explanation. Raw synthesizable SystemVerilog module dut, matching interface exactly. No Markdown. Classify circuit first: combinational circuits have no clock, reset, storage or edge-triggered blocks unless explicitly requested. Use continuous assignments or complete combinational blocks. Sequential circuits use declared clock/reset ports and nonblocking assignments. For synchronous reset, sensitivity list contains only clock edge. Never invent ports or signals. No external calls.')

def check_half_rtl(rtl):
    code = re.sub(r'/\*.*?\*/|//[^\n]*', '', rtl, flags=re.S)
    if re.search(r'\b(?:posedge|negedge|always_ff|always_latch|clk|rst|reset)\b', code):
        raise ValueError('Half adder is combinational: remove clock/reset and edge-triggered or latch logic. Use combinational assignments matching the four ports.')

def normalize_top(code):
    # Only rename an unambiguous single-module declaration. Preserve logic.
    masked = re.sub(r'/\*.*?\*/|//[^\n]*|"(?:\\.|[^"\\])*"', lambda m: ' ' * len(m.group()), code, flags=re.S)
    names = list(re.finditer(r'\bmodule\s+(?:automatic\s+|static\s+)?([A-Za-z_][A-Za-z0-9_$]*)\b', masked))
    if len(names) != 1 or names[0].group(1) == 'dut': return code, None
    m = names[0]; old = m.group(1)
    if len(re.findall(r'(?<![\w$])'+re.escape(old)+r'(?![\w$])', masked)) != 1: return code, None
    return code[:m.start(1)]+'dut'+code[m.end(1):], 'Renamed single top module '+old+' to dut; logic unchanged.'

TB_SYSTEM = ('Return JSON only with interface, testbench, cases. Testbench must be raw SystemVerilog, preserve newlines, no Markdown or emphasis. Module tb instantiates dut. Use independent expected values; drive inputs away from sampling edges, sample after nonblocking updates. Use $fatal(1,"failure") only on failure, and $display("TESTS_PASSED"); $finish; only after all tests. Include edge cases. Only wave.vcd is allowed for waveform output.')

def clean(code):
    if isinstance(code,list) and all(isinstance(x,str) for x in code): code='\n'.join(code)
    if not isinstance(code,str): raise ValueError('Expected HDL source string, received '+type(code).__name__)
    if not code.strip(): raise ValueError('Empty HDL source')
    code=code.strip()
    if code.startswith('```') and code.endswith('```'):
        code=code.split('\n',1)[1][:-3].strip()
    validate(code)
    return code

def design(spec,model,attempts=3,goal='Balanced',reference=False, fallback=False, half=False):
    if reference and half: raise ValueError('Select only one benchmark')
    if reference: spec=REFERENCE_SPEC
    if half: spec=HALF_SPEC
    result={'specification':spec,'model':model,'objective':goal,'attempts':[],'passed':False,'rtl':'','testbench':'','reference_test':reference or half,'rtl_origin':'AI-generated','normalizations':[]}
    with tempfile.TemporaryDirectory(prefix='fpga-ai-') as tmp:
        d=pathlib.Path(tmp)
        if reference:
            plan={'interface':'input clk, input rst, output [3:0] count','testbench':REFERENCE_TB,'cases':['Initial reset','All count values','Overflow','No asynchronous reset','Reset on rising edge']}
        elif half:
            plan={'interface':'input a, input b, output sum, output carry','testbench':HALF_TB,'cases':['00 -> 00','01 -> 01','10 -> 01','11 -> 10 (carry,sum)']}
        else:
            errors=[]
            for _ in range(3):
                try:
                    plan=ask(model,TB_SYSTEM,'Specification: '+spec+'\nReturn testbench and interface as strings. Previous errors: '+str(errors))
                    clean(plan['testbench'])
                    if not isinstance(plan['interface'],str): raise ValueError('Interface must be a string')
                    break
                except (ValueError,KeyError,TypeError) as e: errors.append(str(e))
            else: raise ValueError('Testbench generation failed: '+ '; '.join(errors))
        tb=clean(plan['testbench']); result.update(testbench=tb,cases=plan.get('cases'),interface=plan['interface'])
        feedback=''; rtl=''; rtl_count=0; tb_repairs=0
        while rtl_count<attempts or (rtl and tb_repairs and result['attempts'] and result['attempts'][-1].get('retry_tb')) or (reference and fallback and result['rtl_origin']=='AI-generated'):
            if not rtl:
                if rtl_count>=attempts:
                    if not (reference and fallback and result['rtl_origin']=='AI-generated'): break
                    rtl=REFERENCE_RTL
                    result.update(rtl=rtl,rtl_origin='Handwritten reference fallback',explanation='AI attempts exhausted. This is a known reference implementation, not AI-generated RTL.')
                else:
                    rtl_count+=1
                    try:
                        candidate=ask(model,RTL_SYSTEM,json.dumps({'specification':spec,'interface':plan['interface'],'objective':goal,'previous_rtl':result['rtl'],'feedback':feedback}))
                        rtl=clean(candidate['rtl'])
                        rtl,note=normalize_top(rtl)
                        if note: result['normalizations'].append(note)
                        result.update(rtl=rtl,explanation=candidate.get('explanation',''))
                        if half: check_half_rtl(rtl)
                    except (ValueError, KeyError, TypeError) as e:
                        feedback='Invalid generated RTL: '+str(e)
                        result['attempts'].append({'attempt':len(result['attempts'])+1,'rtl_attempt':rtl_count,'log':feedback,'passed':False,'origin':'AI-generated'})
                        rtl=''
                        continue
            (d/'dut.sv').write_text(rtl); (d/'tb.sv').write_text(tb)
            rc,log=run(['iverilog','-g2012','-s','dut','-tnull','dut.sv'],d)
            if rc:
                result['attempts'].append({'attempt':len(result['attempts'])+1,'rtl_attempt':rtl_count,'log':'RTL-only compilation failed:\n'+log,'passed':False,'origin':result['rtl_origin']})
                if result['rtl_origin']!='AI-generated': break
                feedback='RTL-only compilation failed:\n'+log; rtl=''; continue
            rc,log=run(['iverilog','-g2012','-s','tb','-o','sim','dut.sv','tb.sv'],d)
            entry={'attempt':len(result['attempts'])+1,'rtl_attempt':rtl_count,'log':log,'passed':False,'origin':result['rtl_origin']}; result['attempts'].append(entry)
            if rc and re.search(r'\btb\.sv:\d+',log) and not (reference or half) and not re.search(r'Unknown module|not a port|Wrong number of ports|Unable to bind',log,re.I) and not re.search(r'\bdut\.sv:',log):
                if tb_repairs>=2:
                    feedback=log+'\nTestbench repair budget exhausted; check RTL interface against testbench.'; rtl=''; continue
                repair=ask(model,TB_SYSTEM,json.dumps({'specification':spec,'interface':plan['interface'],'testbench':tb,'compiler_errors':log,'instruction':'Repair testbench syntax only; preserve interface and all expected behavior.'}))
                tb=clean(repair['testbench']); result['testbench']=tb; tb_repairs+=1; entry['retry_tb']=True; continue
            if rc==0:
                rc,sim=run(['vvp','-n','sim'],d); log+='\n'+sim
            passed=rc==0 and 'TESTS_PASSED' in log.splitlines()
            entry.update(log=log,passed=passed); result['passed']=passed
            if passed:
                rc,syn=run(['yosys','-p','read_verilog -sv dut.sv; synth -top dut; stat'],d,60)
                result.update(synthesis_ok=rc==0,synthesis_log=syn)
                if (d/'wave.vcd').exists() and (d/'wave.vcd').stat().st_size<10_000_000: result['waveform']=(d/'wave.vcd').read_text(errors='replace')
                break
            if result['rtl_origin']!='AI-generated': break
            feedback=log+'\nTestbench:\n'+tb; rtl=''
        result.update(rtl_count=rtl_count,tb_repairs=tb_repairs)
        return result