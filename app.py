import streamlit as st
import json, shutil
from engine import design, REFERENCE_SPEC, HALF_SPEC
st.set_page_config(page_title='FPGA AI Studio',page_icon='⚙️',layout='wide')
st.title('FPGA AI Studio')
st.caption('Version 5 • Local AI • RTL design • Functional verification')
st.warning('Experimental tool. AI-generated RTL and tests may both be wrong. Run only trusted specifications on a non-sensitive machine; simulation is not a security sandbox.')
with st.sidebar:
    model=st.text_input('Ollama model','fpga-ai')
    goal=st.selectbox('Design objective',['Balanced','Minimum area','Speed','Low switching activity'])
    attempts=st.slider('Maximum RTL attempts',1,5,3)
    for name in ['iverilog','vvp','yosys','ollama']:
        st.write(('✅ ' if shutil.which(name) else '❌ ')+name)
spec=st.text_area('Circuit specification','Design a 4-bit synchronous up-counter with active-high synchronous reset. Increment on each rising clock edge and wrap from 15 to 0.',height=130)
benchmark=st.selectbox('Independent verification benchmark',['None (AI-generated tests)','4-bit synchronous counter','Half adder'])
reference=benchmark=='4-bit synchronous counter'
half=benchmark=='Half adder'
if half: st.info('Benchmark overrides the text specification: '+HALF_SPEC)
if reference: st.info('Benchmark overrides the text specification: '+REFERENCE_SPEC)
fallback=st.checkbox('Allow handwritten reference fallback if AI fails', disabled=not reference, value=False)
request_key=(spec,model,goal,attempts,reference,fallback,half)
if st.session_state.get('request_key') != request_key:
    st.session_state.pop('result',None)
if st.button('Generate and verify',type='primary'):
    st.session_state.pop('result',None)
    st.session_state['request_key']=request_key
    if not spec.strip(): st.error('Enter a specification.')
    else:
        try:
            with st.spinner('Generating testbench, RTL and running verification…'): st.session_state['result']=design(spec,model,attempts,goal,reference,fallback,half)
        except Exception as e:
            st.error('Current generation failed: '+str(e))
            st.exception(e)
if 'result' in st.session_state:
    r=st.session_state['result']
    st.caption('Result specification: '+r['specification'])
    if not r.get('reference_test'): st.warning('AI-generated tests are not independent verification of the specification.')
    if r['passed']:
        st.success('Simulation tests passed')
    else:
        st.error('Verification failed; review logs.')
    st.write('RTL origin: '+r.get('rtl_origin','AI-generated'))
    for note in r.get('normalizations',[]): st.info(note)
    st.caption('Testbench repairs: '+str(r.get('tb_repairs',0)))
    a,b,c=st.columns(3); a.metric('RTL attempts',r.get('rtl_count',len(r['attempts']))); b.metric('Simulation','PASS' if r['passed'] else 'FAIL'); c.metric('Synthesis','PASS' if r.get('synthesis_ok') else 'Not passed / unavailable')
    tabs=st.tabs(['RTL','Testbench','Simulation logs','Synthesis','Report'])
    with tabs[0]: st.code(r['rtl'],language='verilog'); st.download_button('Download RTL',r['rtl'],'dut.sv'); st.write(r.get('explanation',''))
    with tabs[1]: st.code(r['testbench'],language='verilog'); st.download_button('Download testbench',r['testbench'],'tb.sv'); st.write(r.get('cases'))
    with tabs[2]:
        for a in r['attempts']: st.subheader('Attempt '+str(a['attempt'])+' — '+a.get('origin','AI-generated')); st.code(a['log'])
        if 'waveform' in r: st.download_button('Download waveform',r['waveform'],'wave.vcd')
    with tabs[3]: st.code(r.get('synthesis_log','Not run')); st.caption('Generic synthesis is not target FPGA timing or power analysis.')
    with tabs[4]: st.download_button('Download JSON report',json.dumps(r,indent=2),'report.json')