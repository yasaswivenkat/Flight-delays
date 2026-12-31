FROM python:3.13-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=5000 LOKY_MAX_CPU_COUNT=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py db.py ml_core.py train_models.py flightdata.csv ./
COPY models ./models
COPY templates ./templates
COPY static ./static
RUN (python -c "import joblib; joblib.load('models/bundle.joblib')" || python train_models.py) && python -c "import db; db.seed_flights_if_empty()" && useradd -m appuser && chown -R appuser:appuser /app
USER appuser
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:' + os.environ.get('PORT', '5000') + '/api/health')"
CMD ["sh", "-c", "gunicorn app:app --bind 0.0.0.0:${PORT} --workers 1 --threads 4 --timeout 120"]
