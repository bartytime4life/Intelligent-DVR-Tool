"""Runs the lip-reading test's own checks. They use drawn clips and scripted answers, never a speech model."""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location('kinescope_test_lab', Path(__file__).parents[1]/'tools/kinescope/TestLab.py')
lab_tests = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab_tests)


def load_tests(loader, tests, pattern):
    return loader.loadTestsFromModule(lab_tests)
