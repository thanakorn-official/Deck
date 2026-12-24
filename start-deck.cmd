@echo off
rem Starts Phone Deck in the background (no window). Messages go to deck.log
start "" "%LOCALAPPDATA%\Programs\Python\Python314\pythonw.exe" "%~dp0deck.py"
