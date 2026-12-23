"""Shared pytest fixtures for backend tests."""
import pytest

from app.rate_limit import reset_rate_limits


@pytest.fixture(autouse=True)
def _reset_rate_limit_state():
    reset_rate_limits()
    yield
    reset_rate_limits()
