FROM eclipse-temurin:21-jre
WORKDIR /app
COPY . .
RUN curl -fL -o paper.jar "https://fill-data.papermc.io/v1/objects/paper-1.21.4.jar" || true
RUN chmod +x start.sh
CMD ["./start.sh"]
