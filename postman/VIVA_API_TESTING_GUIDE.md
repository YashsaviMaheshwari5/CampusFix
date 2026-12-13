# CampusFix API Testing Guide

## Purpose
This guide explains how to test CampusFix APIs using Postman.

## Before Testing
1. Start the CampusFix backend.
2. Confirm that the backend is running.
3. Open the existing CampusFix Postman collection.
4. Set the base URL to your local backend address.

## Authentication
1. Send the login request with valid credentials.
2. Keep the session cookie for authenticated requests.
3. Use the same Postman session for protected endpoints.

## Testing Notes
- GET requests retrieve information.
- POST requests may create records.
- PUT or PATCH requests may update records.
- DELETE requests may permanently remove records.

Use only a development database that you own or are authorized to test.

## Important
Never use real student information or production records while experimenting.
