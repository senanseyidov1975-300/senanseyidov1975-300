#!/usr/bin/env bash
echo "eula=true" > eula.txt
java -Xms128M -Xmx384M -XX:+UseG1GC -XX:MaxGCPauseMillis=100 -jar paper.jar --nogui
