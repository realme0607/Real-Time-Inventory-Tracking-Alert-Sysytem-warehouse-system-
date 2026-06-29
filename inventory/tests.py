from django.test import TestCase
from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from rest_framework import status
from rest_framework.test import APITestCase
from unittest.mock import patch

from .models import Supplier, Product, StockTransaction, LowStockAlert

class InventoryModelsTestCase(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='admin_user', password='password123')
        self.supplier = Supplier.objects.create(
            name="Global Electronics",
            contact_email="supply@global.com",
            phone="+123456789",
            address="123 Supply Ave"
        )
        self.product = Product.objects.create(
            name="Laptop",
            sku="LAP-100",
            price=999.99,
            quantity=0,
            minimum_stock_level=5,
            supplier=self.supplier
        )

    def test_supplier_creation(self):
        self.assertEqual(str(self.supplier), "Global Electronics")

    def test_product_creation(self):
        self.assertEqual(str(self.product), "Laptop (LAP-100)")
        self.assertEqual(self.product.quantity, 0)

    @patch('inventory.tasks.send_low_stock_email_alert.delay')
    def test_stock_in_transaction(self, mock_email_task):
        # Create stock transaction to add stock
        tx = StockTransaction.objects.create(
            product=self.product,
            transaction_type='IN',
            quantity=10,
            performed_by=self.user,
            notes="Initial stock arrival"
        )
        self.product.refresh_from_db()
        self.assertEqual(self.product.quantity, 10)
        # Stock is 10 which is >= minimum_stock_level (5). No alert should be created.
        self.assertEqual(LowStockAlert.objects.count(), 0)
        mock_email_task.assert_not_called()

    @patch('inventory.tasks.send_low_stock_email_alert.delay')
    def test_stock_out_transaction_below_threshold(self, mock_email_task):
        # Add stock first
        StockTransaction.objects.create(
            product=self.product,
            transaction_type='IN',
            quantity=10,
            performed_by=self.user
        )
        
        # Pull stock out so it drops below threshold (5)
        # Current stock = 10. Subtract 7 -> stock = 3 (under 5)
        tx = StockTransaction.objects.create(
            product=self.product,
            transaction_type='OUT',
            quantity=7,
            performed_by=self.user,
            notes="Sold to client"
        )
        self.product.refresh_from_db()
        self.assertEqual(self.product.quantity, 3)
        
        # Verify LowStockAlert is created
        alerts = LowStockAlert.objects.filter(product=self.product)
        self.assertEqual(alerts.count(), 1)
        alert = alerts.first()
        self.assertEqual(alert.current_quantity, 3)
        self.assertEqual(alert.threshold, 5)
        self.assertEqual(alert.status, 'PENDING')
        
        # Verify celery task was dispatched
        mock_email_task.assert_called_once_with(alert.id)

    def test_insufficient_stock_out_fails(self):
        # Current stock is 0. Try to pull 5 out.
        tx = StockTransaction(
            product=self.product,
            transaction_type='OUT',
            quantity=5,
            performed_by=self.user
        )
        with self.assertRaises(ValidationError):
            tx.save()

    def test_invalid_transaction_quantity_fails(self):
        tx_negative = StockTransaction(
            product=self.product,
            transaction_type='IN',
            quantity=-5,
            performed_by=self.user
        )
        with self.assertRaises(ValidationError):
            tx_negative.save()

        tx_zero = StockTransaction(
            product=self.product,
            transaction_type='IN',
            quantity=0,
            performed_by=self.user
        )
        with self.assertRaises(ValidationError):
            tx_zero.save()


class InventoryAPITestCase(APITestCase):
    def setUp(self):
        # Create users
        self.user = User.objects.create_user(username='staff_user', password='password123', email='staff@warehouse.com')
        
        # Create initial data
        self.supplier = Supplier.objects.create(
            name="Reliable Parts Corp",
            contact_email="parts@reliable.com",
            phone="+987654321"
        )
        self.product = Product.objects.create(
            name="Keyboard",
            sku="KEY-200",
            price=49.99,
            quantity=15,
            minimum_stock_level=10,
            supplier=self.supplier
        )

        # Authenticate via JWT
        # We can either make a login request or force authenticate
        self.client.force_authenticate(user=self.user)

    def test_user_registration(self):
        # Logout to test public registration
        self.client.force_authenticate(user=None)
        payload = {
            "username": "new_operator",
            "email": "operator@warehouse.com",
            "password": "securepassword"
        }
        response = self.client.post('/api/auth/register/', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(User.objects.filter(username="new_operator").exists())

    def test_unauthenticated_blocked(self):
        self.client.force_authenticate(user=None)
        response = self.client.get('/api/products/')
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_supplier_list(self):
        response = self.client.get('/api/suppliers/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        # Results are paginated, check standard structure
        self.assertIn('results', response.data)
        self.assertEqual(len(response.data['results']), 1)

    def test_product_creation(self):
        payload = {
            "name": "Mouse",
            "sku": "MOU-300",
            "price": "19.99",
            "minimum_stock_level": 8,
            "supplier_id": self.supplier.id
        }
        response = self.client.post('/api/products/', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['name'], "Mouse")
        self.assertEqual(response.data['sku'], "MOU-300")
        self.assertEqual(response.data['quantity'], 0) # Quantity must be read_only

    def test_create_transaction_api(self):
        payload = {
            "product": self.product.id,
            "transaction_type": "IN",
            "quantity": 5,
            "notes": "Restocking via API"
        }
        response = self.client.post('/api/transactions/', payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['performed_by_username'], "staff_user")
        
        self.product.refresh_from_db()
        self.assertEqual(self.product.quantity, 20)

    def test_report_endpoint(self):
        response = self.client.get('/api/reports/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn('summary', response.data)
        self.assertIn('recent_alerts', response.data)
        
        summary = response.data['summary']
        self.assertEqual(summary['total_products'], 1)
        self.assertEqual(summary['total_stock_quantity'], 15)
        # total_inventory_value = 15 * 49.99 = 749.85
        self.assertEqual(float(summary['total_inventory_value']), 749.85)
        self.assertEqual(summary['low_stock_products_count'], 0)
