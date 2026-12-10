FROM eclipse-temurin:21-jre
WORKDIR /app
COPY . .
RUN curl -fL -o paper.jar "5ee4f542f628a14c644410b08c94ea42e772ef4d29fe92973636b6813d4eaffc"
RUN chmod +x start.sh
CMD ["./start.sh"]
