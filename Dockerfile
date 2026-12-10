FROM eclipse-temurin:21-jre

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates jq netcat-openbsd \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /server

# --- Paper 1.21.4 (build 232); alternativ olaraq Fill v3 API-dən son build ---
RUN curl -fsSL -o paper.jar "https://api.papermc.io/v2/projects/paper/versions/1.21.4/builds/232/downloads/paper-1.21.4-232.jar" \
 || curl -fsSL -o paper.jar "$(curl -fsSL https://fill.papermc.io/v3/projects/paper/versions/1.21.4/builds/latest | jq -r '.downloads."server:default".url')" ; \
    test "$(stat -c%s paper.jar)" -gt 1000000

# --- playit.gg agenti (ictimai TCP tunel üçün) ---
RUN curl -fsSL -o /opt/playit "https://github.com/playit-cloud/playit-agent/releases/latest/download/playit-linux-amd64" \
 && chmod +x /opt/playit

# --- Vanilla jar-ı build zamanı yüklə/patch et (runtime-da RAM və vaxt qənaəti) ---
RUN echo "eula=true" > eula.txt \
 && java -Dpaperclip.patchonly=true -jar paper.jar || true

COPY server.properties /server/server.properties
COPY start.sh /server/start.sh
RUN sed -i 's/\r$//' /server/start.sh && chmod +x /server/start.sh

EXPOSE 25565
CMD ["/server/start.sh"]
