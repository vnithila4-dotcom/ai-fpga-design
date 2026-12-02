import os, sys, tempfile
os.environ["FPGA_DATA_DIR"] = tempfile.mkdtemp(prefix="fpga-test-")
os.environ["AI_API_KEY"] = ""; os.environ["GROQ_API_KEY"] = ""
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
