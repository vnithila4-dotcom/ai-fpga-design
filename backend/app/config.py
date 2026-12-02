"""Runtime configuration. Everything comes from environment variables (see .env.example)."""
from __future__ import annotations

import os
import shutil
from dataclasses import dataclass, field
from pathlib import Path


def _load_dotenv() -> None:
    for candidate in (Path(__file__).resolve().parents[1] / ".env", Path.cwd() / ".env"):
        if candidate.is_file():
            for line in candidate.read_text().splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_dotenv()


@dataclass
class Settings:
    data_dir: Path = field(default_factory=lambda: Path(os.path.expanduser(os.environ.get("FPGA_DATA_DIR", "~/.ai-fpga-studio/data"))))
    # AI provider: any OpenAI-compatible chat-completions endpoint with tool calling.
    ai_base_url: str = field(default_factory=lambda: os.environ.get("AI_BASE_URL", "https://api.groq.com/openai/v1"))
    ai_api_key: str = field(default_factory=lambda: os.environ.get("AI_API_KEY") or os.environ.get("GROQ_API_KEY", ""))
    ai_model: str = field(default_factory=lambda: os.environ.get("AI_MODEL", "openai/gpt-oss-120b"))
    ai_max_steps: int = field(default_factory=lambda: int(os.environ.get("AI_MAX_STEPS", "16")))
    ai_max_seconds: int = field(default_factory=lambda: int(os.environ.get("AI_MAX_SECONDS", "300")))
    # Tool execution
    runner: str = field(default_factory=lambda: os.environ.get("TOOL_RUNNER", "auto"))  # auto | docker | local
    docker_image: str = field(default_factory=lambda: os.environ.get("TOOL_DOCKER_IMAGE", "fpga-studio-tools:latest"))
    compile_timeout: int = field(default_factory=lambda: int(os.environ.get("COMPILE_TIMEOUT", "30")))
    sim_timeout: int = field(default_factory=lambda: int(os.environ.get("SIM_TIMEOUT", "60")))
    synth_timeout: int = field(default_factory=lambda: int(os.environ.get("SYNTH_TIMEOUT", "120")))
    max_vcd_bytes: int = field(default_factory=lambda: int(os.environ.get("MAX_VCD_BYTES", str(128 * 1024 * 1024))))
    cors_origins: list[str] = field(default_factory=lambda: os.environ.get("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(","))

    @property
    def db_path(self) -> Path:
        return self.data_dir / "studio.sqlite3"

    @property
    def runs_dir(self) -> Path:
        return self.data_dir / "runs"

    @property
    def ai_configured(self) -> bool:
        return bool(self.ai_api_key.strip())


settings = Settings()
settings.data_dir.mkdir(parents=True, exist_ok=True)
settings.runs_dir.mkdir(parents=True, exist_ok=True)


def tool_path(name: str) -> str | None:
    extra = os.pathsep.join(["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"])
    return shutil.which(name, path=os.environ.get("PATH", "") + os.pathsep + extra)
